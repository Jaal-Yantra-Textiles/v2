import Foundation

// #2909 — albums JYT asked this partner about: per piece, hand-spun or
// mill-spun and the wholesale / retail ₹ range. Same shapes as the web page
// (`/partners/album-review-links`, signed in). Mirrors the Android
// AlbumReviewModels.kt.

struct AlbumReviewSummary: Codable, Identifiable, Hashable {
  let id: String
  var label: String?
  var usable: Bool?
  var expires_at: String?
  var folder_name: String?
  var photo_count: Int?
  var piece_count: Int?
  var answered_cards: Int?
  var cover_url: String?

  var title: String { label ?? folder_name ?? "Photos" }
  var isOpen: Bool { usable == true }
  var isDone: Bool { (piece_count ?? 0) > 0 && (answered_cards ?? 0) >= (piece_count ?? 0) }
}

struct AlbumReviewListResponse: Codable {
  var album_reviews: [AlbumReviewSummary]?
}

struct AlbumReviewHeader: Codable, Hashable {
  var id: String?
  var label: String?
  var usable: Bool?
  var expires_at: String?
  var folder_name: String?
}

struct AlbumPhoto: Codable, Identifiable, Hashable {
  let id: String
  var url: String
  var name: String?
}

struct AlbumAnswer: Codable, Hashable {
  var spinning: String?
  var wholesale_min: Double?
  var wholesale_max: Double?
  var retail_min: Double?
  var retail_max: Double?
  var note: String?
}

struct AlbumCard: Codable, Identifiable, Hashable {
  let key: String
  var photos: [AlbumPhoto]
  var answered: Bool?
  var answer: AlbumAnswer?

  var id: String { key }
  var isAnswered: Bool { answered == true }
}

struct AlbumReviewDetail: Codable {
  var review: AlbumReviewHeader?
  var photo_count: Int?
  var cards: [AlbumCard]?
  var answered_cards: Int?
}

struct SaveAlbumCardBody: Codable {
  var media_file_ids: [String]
  var spinning: String?
  var wholesale_min: String?
  var wholesale_max: String?
  var retail_min: String?
  var retail_max: String?
  var note: String?
}

/// What the partner is typing for one piece. Prices stay text, as typed.
struct AlbumDraft: Codable, Equatable {
  var spinning: String?
  var wholesaleMin = ""
  var wholesaleMax = ""
  var retailMin = ""
  var retailMax = ""
  var note = ""
}

/// Pure rules shared by the screen; unit-tested on Android with the same cases.
enum AlbumReviewRules {
  static let spinning: [(value: String, label: String, hint: String)] = [
    ("hand_spun", "Hand-spun", "हाथ से काता"),
    ("mill_spun", "Mill-spun", "मशीन से काता"),
    ("not_sure", "Not sure", "पता नहीं"),
  ]

  /// Rupees as typed: digits only, no paise.
  static func digits(_ s: String) -> String { String(s.filter(\.isNumber).prefix(9)) }

  private static func whole(_ v: Double?) -> String {
    guard let v else { return "" }
    return v.rounded() == v ? String(Int64(v)) : String(v)
  }

  static func draft(of a: AlbumAnswer?) -> AlbumDraft {
    AlbumDraft(
      spinning: a?.spinning,
      wholesaleMin: whole(a?.wholesale_min),
      wholesaleMax: whole(a?.wholesale_max),
      retailMin: whole(a?.retail_min),
      retailMax: whole(a?.retail_max),
      note: a?.note ?? "")
  }

  static func body(_ ids: [String], _ d: AlbumDraft) -> SaveAlbumCardBody {
    func t(_ s: String) -> String? {
      let v = s.trimmingCharacters(in: .whitespaces)
      return v.isEmpty ? nil : v
    }
    return SaveAlbumCardBody(
      media_file_ids: ids, spinning: d.spinning,
      wholesale_min: t(d.wholesaleMin), wholesale_max: t(d.wholesaleMax),
      retail_min: t(d.retailMin), retail_max: t(d.retailMax), note: t(d.note))
  }

  static func isDirty(_ card: AlbumCard, _ d: AlbumDraft) -> Bool { draft(of: card.answer) != d }

  /// Start at the remembered piece (found by photo, so clubbing keeps it), else the first unanswered.
  static func startIndex(_ cards: [AlbumCard], photoId: String?) -> Int {
    guard !cards.isEmpty else { return 0 }
    if let photoId, let at = cards.firstIndex(where: { $0.photos.contains { $0.id == photoId } }) {
      return at
    }
    return cards.firstIndex(where: { !$0.isAnswered }) ?? 0
  }

  static func nextUnanswered(_ cards: [AlbumCard], from: Int) -> Int? {
    if from + 1 < cards.count, let i = (from + 1..<cards.count).first(where: { !cards[$0].isAnswered }) { return i }
    return (0..<max(0, from)).first(where: { !cards[$0].isAnswered })
  }
}

/// Where they were and what they typed, per album, on this phone. The server
/// stays the truth for anything saved.
enum AlbumProgress {
  private static let defaults = UserDefaults.standard

  static func piece(_ linkId: String) -> String? { defaults.string(forKey: "album-review.piece.\(linkId)") }
  static func setPiece(_ linkId: String, _ photoId: String) {
    defaults.set(photoId, forKey: "album-review.piece.\(linkId)")
  }

  static func draft(_ linkId: String, _ cardKey: String) -> AlbumDraft? {
    guard let data = defaults.data(forKey: "album-review.draft.\(linkId).\(cardKey)") else { return nil }
    return try? JSONDecoder().decode(AlbumDraft.self, from: data)
  }

  static func setDraft(_ linkId: String, _ cardKey: String, _ d: AlbumDraft?) {
    let key = "album-review.draft.\(linkId).\(cardKey)"
    if let d, let data = try? JSONEncoder().encode(d) { defaults.set(data, forKey: key) } else { defaults.removeObject(forKey: key) }
  }
}
