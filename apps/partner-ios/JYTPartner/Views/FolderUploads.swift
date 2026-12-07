import Foundation

/// The folder-upload queue — the Swift counterpart of the Android
/// FolderUploadManager. Uploads run outside the folder screen so leaving
/// mid-upload never cancels what's in flight; the folder list can keep
/// counting active uploads while the detail screen shows progress.
///
/// One file at a time, like Android: a gallery trip of twenty photos would
/// otherwise run twenty multipart uploads at once.
@MainActor
final class FolderUploads: ObservableObject {
  static let shared = FolderUploads()

  enum State {
    case pending
    case uploading
    case done
    case failed
  }

  struct Upload: Identifiable {
    let id: UUID
    let folderID: String
    let fileName: String
    let file: PartnerAPI.FolderUploadInput
    var state: State
    var progress: Int
    var error: String?

    init(folderID: String, file: PartnerAPI.FolderUploadInput) {
      self.id = UUID()
      self.folderID = folderID
      self.fileName = file.filename
      self.file = file
      self.state = .pending
      self.progress = 0
      self.error = nil
    }
  }

  @Published private(set) var uploads: [Upload] = []
  /// True while the worker is draining one file.
  private var working = false

  private init() {}

  /// Every upload queued for one folder, in the order it was added.
  func forFolder(_ folderID: String) -> [Upload] {
    uploads.filter { $0.folderID == folderID }
  }

  func enqueue(folderID: String, pick: MediaFilePick) {
    enqueue(
      folderID: folderID,
      file: PartnerAPI.FolderUploadInput(
        filename: pick.filename,
        mimeType: pick.mimeType,
        data: pick.data))
  }

  func enqueue(folderID: String, file: PartnerAPI.FolderUploadInput) {
    uploads.append(Upload(folderID: folderID, file: file))
    pump()
  }

  func retry(_ id: UUID) {
    guard let index = uploads.firstIndex(where: { $0.id == id }),
          uploads[index].state == .failed else { return }
    uploads[index].state = .pending
    uploads[index].progress = 0
    uploads[index].error = nil
    pump()
  }

  func remove(_ id: UUID) {
    uploads.removeAll { $0.id == id }
  }

  func clear(_ folderID: String, state: State) {
    uploads.removeAll { $0.folderID == folderID && $0.state == state }
  }

  /// Start the next pending file unless one is already running.
  private func pump() {
    guard !working,
          let next = uploads.first(where: { $0.state == .pending })
    else { return }
    working = true
    begin(next)

    Task {
      do {
        _ = try await PartnerAPI.shared.uploadToSharedFolder(
          folderId: next.folderID,
          file: next.file
        ) { [weak self] progress in
          Task { @MainActor in
            self?.setProgress(next.id, progress)
          }
        }
        finish(next.id, error: nil)
      } catch {
        finish(next.id, error: error.localizedDescription)
      }
      pump()
    }
  }

  private func begin(_ upload: Upload) {
    guard let index = uploads.firstIndex(where: { $0.id == upload.id }) else { return }
    uploads[index].state = .uploading
    uploads[index].progress = 0
    uploads[index].error = nil
  }

  private func setProgress(_ id: UUID, _ progress: Int) {
    guard let index = uploads.firstIndex(where: { $0.id == id }) else { return }
    uploads[index].progress = progress
  }

  private func finish(_ id: UUID, error: String?) {
    working = false
    guard let index = uploads.firstIndex(where: { $0.id == id }) else { return }
    uploads[index].state = error == nil ? .done : .failed
    uploads[index].error = error
    if error == nil { uploads[index].progress = 100 }
  }
}
