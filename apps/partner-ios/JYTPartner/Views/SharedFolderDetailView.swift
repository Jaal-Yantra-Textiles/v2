import PhotosUI
import SwiftUI
import UIKit

/// One shared folder: its files and the upload that adds to them — the
/// mobile counterpart of the partner-ui's folder detail. Photos and videos
/// come from the camera or a multi-select gallery trip and go straight to
/// S3 through the same multipart presigned flow the web uses. Uploads run
/// in the shared FolderUploads queue, so picking more — or leaving the
/// folder — never cancels what's in flight. A comment thread sits under
/// every file. Mirrors the Android SharedFolderDetailScreen.
struct SharedFolderDetailView: View {
  let folderID: String

  @ObservedObject private var uploadQueue = FolderUploads.shared

  @State private var folder: SharedFolder?
  @State private var loading = true
  @State private var errorText: String?
  @State private var pickerItems: [PhotosPickerItem] = []
  @State private var showCamera = false
  @State private var viewerIndex: Int?
  @State private var commentsFor: SharedFolderMediaFile?
  /// How many queued uploads had finished last time we looked — a new DONE
  /// means the folder's file list is stale.
  @State private var finishedSeen = -1

  private let columns = Array(
    repeating: GridItem(.flexible(), spacing: 4), count: 3)

  private var mine: [FolderUploads.Upload] {
    uploadQueue.forFolder(folderID)
  }
  private var activeUploads: [FolderUploads.Upload] {
    mine.filter { $0.state == .pending || $0.state == .uploading }
  }
  private var failedUploads: [FolderUploads.Upload] {
    mine.filter { $0.state == .failed }
  }
  private var doneUploads: [FolderUploads.Upload] {
    mine.filter { $0.state == .done }
  }
  private var finishedCount: Int {
    doneUploads.count + failedUploads.count
  }
  private var viewableURLs: [String] {
    (folder?.mediaList ?? []).compactMap { $0.file_path }
  }

  var body: some View {
    Group {
      if loading && folder == nil {
        ProgressView()
          .controlSize(.large)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
      } else if let folder {
        content(folder)
      } else {
        ScrollView {
          PartnerContentError(
            title: "Couldn't load this folder",
            message: errorText ?? ""
          ) { Task { await load() } }
        }
      }
    }
    .jytPage()
    .navigationTitle(folder?.name ?? "Folder")
    .navigationBarTitleDisplayMode(.inline)
    .task { await load() }
    .onChange(of: pickerItems) { items in
      importPicked(items)
    }
    .onChange(of: finishedCount) { count in
      if finishedSeen >= 0 && count > finishedSeen {
        Task { await load() }
      }
      finishedSeen = count
    }
    .sheet(item: $commentsFor) { media in
      FolderCommentsSheet(folderID: folderID, media: media)
    }
    .fullScreenCover(isPresented: Binding(
      get: { viewerIndex != nil },
      set: { if !$0 { viewerIndex = nil } }
    )) {
      FolderMediaViewer(
        urls: viewableURLs,
        startIndex: viewerIndex ?? 0)
    }
  }

  @ViewBuilder
  private func content(_ folder: SharedFolder) -> some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 10) {
        summary(folder)
        queuePanel
        if folder.mediaList.isEmpty && activeUploads.isEmpty {
          PartnerContentEmpty(
            icon: "folder",
            title: "No files yet",
            subtitle: "Add photos or videos for the JYT team with the button above.")
        } else {
          LazyVGrid(columns: columns, spacing: 4) {
            ForEach(folder.mediaList) { media in
              FolderMediaTile(
                media: media,
                onOpen: { open(media) },
                onComments: { commentsFor = media })
            }
          }
        }
      }
      .padding(.horizontal, 16)
      .padding(.top, 4)
      .padding(.bottom, 16)
    }
    .refreshable { await load() }
    .fullScreenCover(isPresented: $showCamera) {
      CameraPicker { pick in
        uploadQueue.enqueue(folderID: folderID, pick: pick)
      }
      .ignoresSafeArea()
    }
  }

  private func summary(_ folder: SharedFolder) -> some View {
    let count = folder.mediaList.count
    return VStack(alignment: .leading, spacing: 8) {
      Text("\(count) file\(count == 1 ? "" : "s") · \(folder.is_public == true ? "Public" : "Private")")
        .font(.footnote)
        .foregroundStyle(.secondary)
      HStack(spacing: 8) {
        PhotosPicker(
          selection: $pickerItems,
          maxSelectionCount: 20,
          matching: .any(of: [.images, .videos])
        ) {
          Label(
            activeUploads.isEmpty ? "Upload photos or videos" : "Add more",
            systemImage: "photo.badge.plus")
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.bordered)
        if UIImagePickerController.isSourceTypeAvailable(.camera) {
          Button {
            showCamera = true
          } label: {
            Image(systemName: "camera")
          }
          .buttonStyle(.bordered)
        }
      }
    }
  }

  @ViewBuilder
  private var queuePanel: some View {
    if !mine.isEmpty {
      VStack(alignment: .leading, spacing: 6) {
        ForEach(activeUploads) { upload in
          VStack(alignment: .leading, spacing: 4) {
            HStack {
              Text(upload.fileName)
                .font(.footnote.weight(.medium))
                .lineLimit(1)
              Spacer(minLength: 8)
              Text(upload.state == .uploading
                   ? "Uploading… \(upload.progress)%"
                   : "Waiting")
                .font(.caption)
                .foregroundStyle(.secondary)
            }
            ProgressView(value: Double(upload.progress), total: 100)
          }
        }
        ForEach(failedUploads) { upload in
          VStack(alignment: .leading, spacing: 2) {
            Text(upload.fileName)
              .font(.footnote.weight(.medium))
            Text(upload.error ?? "Upload failed")
              .font(.caption)
              .foregroundStyle(.red)
            HStack {
              Button("Retry") { uploadQueue.retry(upload.id) }
                .font(.footnote)
              Button("Remove") { uploadQueue.remove(upload.id) }
                .font(.footnote)
            }
          }
        }
        if !doneUploads.isEmpty {
          HStack {
            Image(systemName: "checkmark.circle")
              .foregroundStyle(.secondary)
            Text("\(doneUploads.count) uploaded")
              .font(.caption)
              .foregroundStyle(.secondary)
            Spacer()
            Button {
              uploadQueue.clear(folderID, state: .done)
            } label: {
              Image(systemName: "xmark")
                .font(.caption)
                .foregroundStyle(.secondary)
            }
          }
        }
      }
    }
  }

  // MARK: - Data

  private func load() async {
    if folder == nil { loading = true }
    do {
      folder = try await PartnerAPI.shared.sharedFolder(folderId: folderID)
      errorText = nil
    } catch {
      if folder == nil { errorText = error.localizedDescription }
    }
    loading = false
  }

  private func importPicked(_ items: [PhotosPickerItem]) {
    guard !items.isEmpty else { return }
    pickerItems = []
    for item in items {
      Task {
        guard let pick = await MediaLoader.load(item) else { return }
        uploadQueue.enqueue(folderID: folderID, pick: pick)
      }
    }
  }

  private func open(_ media: SharedFolderMediaFile) {
    guard let path = media.file_path,
          let index = viewableURLs.firstIndex(of: path) else { return }
    viewerIndex = index
  }
}

// MARK: - Tile

private struct FolderMediaTile: View {
  let media: SharedFolderMediaFile
  let onOpen: () -> Void
  let onComments: () -> Void

  private var extensionLabel: String {
    let name = media.original_name ?? media.file_name ?? "File"
    let ext = name.split(separator: ".").last.map(String.init) ?? "file"
    return ext.uppercased()
  }

  var body: some View {
    Color.clear
      .aspectRatio(1, contentMode: .fit)
      .overlay {
        if let path = media.file_path, let url = URL(string: path) {
          AsyncImage(url: url) { phase in
            switch phase {
            case .success(let image):
              image.resizable().scaledToFill()
            case .failure:
              fallback
            default:
              ZStack {
                Color.secondary.opacity(0.12)
                ProgressView()
              }
            }
          }
        } else {
          fallback
        }
      }
      .clipShape(RoundedRectangle(cornerRadius: 10))
      .overlay(alignment: .topLeading) {
        Button(action: onComments) {
          Image(systemName: "bubble.left.fill")
            .font(.system(size: 10, weight: .semibold))
            .foregroundStyle(.white)
            .padding(5)
            .background(.black.opacity(0.45), in: Circle())
        }
        .padding(4)
      }
      .overlay(alignment: .bottomTrailing) {
        if media.isVideo {
          Image(systemName: "play.circle.fill")
            .font(.title3)
            .foregroundStyle(.white, .black.opacity(0.45))
            .padding(4)
        }
      }
      .contentShape(Rectangle())
      .onTapGesture(perform: onOpen)
  }

  private var fallback: some View {
    ZStack {
      Color.secondary.opacity(0.12)
      Text(extensionLabel)
        .font(.caption.weight(.semibold))
        .foregroundStyle(.secondary)
    }
  }
}

// MARK: - Comments

private struct FolderCommentsSheet: View {
  let folderID: String
  let media: SharedFolderMediaFile

  @Environment(\.dismiss) private var dismiss
  @State private var comments: [FolderMediaComment]?
  @State private var newComment = ""
  @State private var sending = false
  @State private var errorText: String?

  private static let date: DateFormatter = {
    let f = DateFormatter()
    f.dateFormat = "MMM d, yyyy"
    return f
  }()

  var body: some View {
    NavigationStack {
      VStack(spacing: 12) {
        ScrollView {
          if let comments {
            if comments.isEmpty {
              Text("No comments yet.")
                .font(.footnote)
                .foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
            } else {
              VStack(alignment: .leading, spacing: 10) {
                ForEach(comments) { comment in
                  VStack(alignment: .leading, spacing: 2) {
                    HStack {
                      Text(authorLabel(comment))
                        .font(.caption.weight(.semibold))
                      Spacer()
                      if let created = comment.created_at {
                        Text(Self.date.string(from: created))
                          .font(.caption)
                          .foregroundStyle(.secondary)
                      }
                    }
                    Text(comment.content ?? "")
                      .font(.footnote)
                  }
                }
              }
            }
          } else {
            ProgressView()
              .frame(maxWidth: .infinity)
              .padding(.vertical, 20)
          }
        }
        if let errorText {
          Text(errorText)
            .font(.caption)
            .foregroundStyle(.red)
        }
        HStack(spacing: 8) {
          TextField("Add a comment", text: $newComment, axis: .vertical)
            .lineLimit(1...3)
            .textFieldStyle(.roundedBorder)
          Button {
            send()
          } label: {
            if sending {
              ProgressView()
            } else {
              Image(systemName: "paperplane.fill")
            }
          }
          .disabled(newComment.trimmingCharacters(in: .whitespaces).isEmpty || sending)
        }
      }
      .padding(16)
      .navigationTitle(media.displayName)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Close") { dismiss() }
        }
      }
    }
    .presentationDetents([.medium, .large])
    .task { await load() }
  }

  private func authorLabel(_ comment: FolderMediaComment) -> String {
    switch comment.author_type {
    case "admin": return "JYT"
    case "partner": return "You"
    default: return comment.author_name ?? "Someone"
    }
  }

  private func load() async {
    do {
      comments = try await PartnerAPI.shared
        .folderMediaComments(folderId: folderID, mediaId: media.id)
        .comments ?? []
      errorText = nil
    } catch {
      comments = []
      errorText = error.localizedDescription
    }
  }

  private func send() {
    let text = newComment.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty, !sending else { return }
    sending = true
    Task {
      do {
        try await PartnerAPI.shared.addFolderMediaComment(
          folderId: folderID, mediaId: media.id, content: text)
        await load()
        newComment = ""
      } catch {
        // Keep the text; the partner retries.
        errorText = error.localizedDescription
      }
      sending = false
    }
  }
}

// MARK: - Viewer

private struct FolderMediaViewer: View {
  let urls: [String]
  let startIndex: Int

  @Environment(\.dismiss) private var dismiss
  @State private var index: Int

  init(urls: [String], startIndex: Int) {
    self.urls = urls
    self.startIndex = startIndex
    _index = State(initialValue: max(0, min(startIndex, urls.count - 1)))
  }

  var body: some View {
    ZStack(alignment: .topTrailing) {
      Color.black.ignoresSafeArea()
      TabView(selection: $index) {
        ForEach(urls.indices, id: \.self) { offset in
          if let url = URL(string: urls[offset]) {
            AsyncImage(url: url) { phase in
              switch phase {
              case .success(let image):
                image.resizable().scaledToFit()
              default:
                ProgressView().tint(.white)
              }
            }
            .tag(offset)
          }
        }
      }
      .tabViewStyle(.page)
      Button {
        dismiss()
      } label: {
        Image(systemName: "xmark")
          .font(.system(size: 15, weight: .semibold))
          .foregroundStyle(.white)
          .padding(9)
          .background(.black.opacity(0.45), in: Circle())
      }
      .padding(16)
    }
  }
}
