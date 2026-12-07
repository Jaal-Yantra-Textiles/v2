import Foundation

// Media folders shared with this partner — the `/partners/shared-folders`
// surface. Files live in S3 (uploaded through the multipart presigned flow)
// and are registered against the folder afterwards. Mirrors the Android
// SharedFolderModels.kt.

struct SharedFolderPerson: Codable, Identifiable, Hashable {
  let id: String
  var first_name: String?
  var last_name: String?

  var displayName: String {
    let joined = [first_name, last_name]
      .compactMap { $0 }
      .joined(separator: " ")
      .trimmingCharacters(in: .whitespaces)
    return joined.isEmpty ? "Person" : joined
  }
}

struct SharedFolderMediaFile: Codable, Identifiable, Hashable {
  let id: String
  var file_name: String?
  var original_name: String?
  var file_path: String?
  var file_type: String?
  var mime_type: String?
  var file_size: Int?
  var created_at: Date?

  /// What the UI calls the file — the original upload name when kept.
  var displayName: String { original_name ?? file_name ?? "File" }

  /// Whether the tile should show a play badge / open in a video player.
  var isVideo: Bool {
    if let mime = mime_type, mime.hasPrefix("video/") { return true }
    if let type = file_type, type.lowercased().contains("video") { return true }
    let ext = (original_name ?? file_name ?? "").lowercased()
    return ["mp4", "mov", "m4v", "webm"].contains { ext.hasSuffix(".\($0)") }
  }
}

struct SharedFolder: Codable, Identifiable, Hashable {
  let id: String
  var name: String
  var slug: String?
  var description: String?
  var path: String?
  var is_public: Bool?
  var media_files: [SharedFolderMediaFile]?
  var assigned_persons: [SharedFolderPerson]?

  var mediaList: [SharedFolderMediaFile] { media_files ?? [] }
  var people: [SharedFolderPerson] { assigned_persons ?? [] }
}

struct SharedFolderListResponse: Codable {
  var shared_folders: [SharedFolder]?
}

struct SharedFolderDetailResponse: Codable {
  let shared_folder: SharedFolder
}

/// A comment left on one file in the folder.
struct FolderMediaComment: Codable, Identifiable, Hashable {
  let id: String
  var content: String?
  var author_type: String?
  var author_name: String?
  var created_at: Date?
}

struct FolderMediaCommentsResponse: Codable {
  var comments: [FolderMediaComment]?
}

struct AddFolderCommentBody: Codable {
  let content: String
}

// MARK: - The multipart presigned upload contract (/partners/medias/uploads/*)

struct InitiateUploadResponse: Codable {
  let uploadId: String
  let key: String
  var partSize: Int?
}

struct UploadPartURL: Codable {
  let partNumber: Int
  let url: String
}

struct UploadPartsResponse: Codable {
  var urls: [UploadPartURL]?
}

/// S3's own casing — the complete route expects PartNumber/ETag verbatim.
struct UploadedPart: Codable {
  let PartNumber: Int
  let ETag: String
}

struct CompleteUploadBody: Codable {
  let uploadId: String
  let key: String
  let parts: [UploadedPart]
  let name: String
  let type: String
  let size: Int
}

struct S3Location: Codable {
  let location: String
  let key: String
}

struct CompleteUploadResponse: Codable {
  let s3: S3Location
}

/// Registers a completed S3 upload against the folder.
struct RegisterFolderUploadBody: Codable {
  let key: String
  let url: String
  let filename: String
  let mimeType: String
  let size: Int
}

struct RegisterFolderUploadResponse: Codable {
  var message: String?
  var media_file: SharedFolderMediaFile?
}
