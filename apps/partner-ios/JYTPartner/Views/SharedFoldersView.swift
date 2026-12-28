import SwiftUI

/// The media folders assigned to this partner — the individual persona's
/// media surface, the same list as the partner-ui's Shared Folders page.
/// Each folder opens for browsing and uploading. Mirrors the Android
/// SharedFoldersScreen.
struct SharedFoldersView: View {
  @ObservedObject private var uploadQueue = FolderUploads.shared

  @State private var folders: [SharedFolder] = []
  @State private var loading = true
  @State private var errorText: String?

  var body: some View {
    NavigationStack {
      JYTList {
        if let errorText, folders.isEmpty {
          Section {
            PartnerContentError(
              title: "Couldn't load folders",
              message: errorText
            ) { Task { await load() } }
          }
        } else if folders.isEmpty && !loading {
          Section {
            PartnerContentEmpty(
              icon: "folder",
              title: "No folders",
              subtitle: "Media folders the JYT team shares with you show up here.")
          }
        } else {
          Section {
            ForEach(folders) { folder in
              NavigationLink {
                SharedFolderDetailView(folderID: folder.id)
              } label: {
                FolderRow(
                  folder: folder,
                  activeUploads: activeUploads(folder.id))
              }
            }
          }
        }
      }
      .listStyle(.insetGrouped)
      .jytListPage()
      .navigationTitle("Folders")
      .toolbar {
        if !folders.isEmpty {
          ToolbarItem(placement: .navigationBarTrailing) {
            Text("\(folders.count) folder\(folders.count == 1 ? "" : "s")")
              .font(.footnote)
              .foregroundStyle(.secondary)
          }
        }
      }
      .overlay {
        if loading && folders.isEmpty && errorText == nil {
          ProgressView().controlSize(.large)
        }
      }
      .refreshable { await load() }
      .task { await load() }
    }
  }

  /// Active (queued or in-flight) uploads for one folder — the badge keeps
  /// counting here while the upload runs in the background.
  private func activeUploads(_ folderID: String) -> Int {
    uploadQueue.forFolder(folderID).filter {
      $0.state == .pending || $0.state == .uploading
    }.count
  }

  private func load() async {
    if folders.isEmpty { loading = true }
    do {
      folders = try await PartnerAPI.shared.sharedFolders().shared_folders ?? []
      errorText = nil
    } catch {
      if folders.isEmpty { errorText = error.localizedDescription }
    }
    loading = false
  }
}

private struct FolderRow: View {
  let folder: SharedFolder
  let activeUploads: Int

  private var fileCount: Int { folder.mediaList.count }

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack(alignment: .firstTextBaseline, spacing: 8) {
        Text(folder.name)
          .font(.body.weight(.semibold))
          .lineLimit(1)
        Spacer(minLength: 8)
        if activeUploads > 0 {
          PartnerBadge(label: "Uploading \(activeUploads)", tone: .active)
        }
        PartnerBadge(
          label: "\(fileCount) file\(fileCount == 1 ? "" : "s")",
          tone: fileCount == 0 ? .muted : .done)
      }
      if let description = folder.description,
         !description.trimmingCharacters(in: .whitespaces).isEmpty {
        Text(description)
          .font(.caption)
          .foregroundStyle(.secondary)
          .lineLimit(2)
      }
    }
    .padding(.vertical, 2)
  }
}
