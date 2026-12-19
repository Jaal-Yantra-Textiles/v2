import SwiftUI

// #2909 — photos JYT asked this partner about. For each piece: hand-spun or
// mill-spun, and the wholesale and retail ₹ range per piece. The same review
// the WhatsApp link opens on the web, signed in here. Mirrors the Android
// AlbumReviewScreen.kt.

// MARK: - Home section

/// "Photos to look at" on Home: open albums only. Shows nothing when there are none.
struct AlbumReviewsSection: View {
  let reviews: [AlbumReviewSummary]
  let open: (String) -> Void

  var body: some View {
    if !reviews.isEmpty {
      Section("Photos to look at") {
        ForEach(reviews) { r in
          Button { open(r.id) } label: {
            HStack(spacing: 12) {
              LoadingPhoto(url: r.cover_url, fill: true)
                .frame(width: 44, height: 44)
                .clipShape(RoundedRectangle(cornerRadius: 8))
              VStack(alignment: .leading, spacing: 2) {
                Text(r.title).font(.subheadline.weight(.medium)).foregroundStyle(.primary)
                Text("\(r.answered_cards ?? 0) of \(r.piece_count ?? 0) pieces answered · spinning and price")
                  .font(.caption).foregroundStyle(.secondary)
              }
              Spacer()
              Text(r.isDone ? "Done" : "Open")
                .font(.caption2.weight(.semibold))
                .padding(.horizontal, 8).padding(.vertical, 3)
                .background((r.isDone ? Color.green : Color.blue).opacity(0.15), in: Capsule())
                .foregroundStyle(r.isDone ? Color.green : Color.blue)
            }
          }
          .buttonStyle(.plain)
        }
      }
    }
  }
}

// MARK: - A photo with a shimmer until it loads, and a retry if it fails

struct LoadingPhoto: View {
  let url: String?
  var fill = false
  @State private var attempt = 0
  @State private var pulse = false

  var body: some View {
    if let url, let u = URL(string: attempt == 0 ? url : url + (url.contains("?") ? "&" : "?") + "r=\(attempt)") {
      AsyncImage(url: u, transaction: Transaction(animation: .easeOut(duration: 0.25))) { phase in
        switch phase {
        case .success(let image):
          if fill { image.resizable().scaledToFill() } else { image.resizable().scaledToFit() }
        case .failure:
          Button { attempt += 1 } label: {
            Text("Photo did not load. Tap to try again.")
              .font(.caption).foregroundStyle(.white).padding()
          }
        default:
          shimmer
        }
      }
      .id(u)
    } else {
      shimmer
    }
  }

  private var shimmer: some View {
    Rectangle()
      .fill(Color(.tertiarySystemFill))
      .opacity(pulse ? 1 : 0.45)
      .animation(.easeInOut(duration: 0.8).repeatForever(autoreverses: true), value: pulse)
      .onAppear { pulse = true }
  }
}

// MARK: - The review

struct AlbumReviewView: View {
  let linkId: String

  @State private var detail: AlbumReviewDetail?
  @State private var loadError: String?
  @State private var index = 0
  @State private var started = false
  @State private var photoIndex = 0
  @State private var drafts: [String: AlbumDraft] = [:]
  @State private var saving = false
  @State private var error: String?
  @State private var flash: String?
  @State private var viewer: Int?
  @State private var lastIndex = 0

  private var cards: [AlbumCard] { detail?.cards ?? [] }

  var body: some View {
    Group {
      if let d = detail {
        if d.review?.usable != true {
          message("This has closed", "Thank you. Ask JYT if you have more to tell.")
        } else if cards.isEmpty {
          message("No photos yet", "There are no photos in this album yet.")
        } else {
          review(d)
        }
      } else if let loadError {
        message("Couldn't load the photos", loadError)
      } else {
        ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
    .navigationTitle(detail?.review?.label ?? "Photos")
    .navigationBarTitleDisplayMode(.inline)
    .task { await load() }
    .refreshable { await load() }
    .fullScreenCover(isPresented: Binding(get: { viewer != nil }, set: { if !$0 { viewer = nil } })) {
      if let start = viewer, cards.indices.contains(index) {
        AlbumPhotoViewer(urls: cards[index].photos.map(\.url), start: start)
      }
    }
  }

  private func message(_ title: String, _ body: String) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(title).font(.headline)
      Text(body).font(.subheadline).foregroundStyle(.secondary)
    }
    .padding(24)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
  }

  @ViewBuilder
  private func review(_ d: AlbumReviewDetail) -> some View {
    let i = min(index, cards.count - 1)
    let card = cards[i]
    let draft = draftFor(card)
    ScrollView {
      VStack(alignment: .leading, spacing: 12) {
        VStack(alignment: .leading, spacing: 4) {
          Text("For each piece: hand-spun or mill-spun, and your price range per piece.")
            .font(.footnote).foregroundStyle(.secondary)
          HStack {
            Text("Piece \(i + 1) of \(cards.count)").font(.subheadline.weight(.semibold))
            Spacer()
            Text(flash ?? "\(d.answered_cards ?? 0) answered").font(.footnote).foregroundStyle(.secondary)
          }
          ProgressView(value: Double(d.answered_cards ?? 0), total: Double(max(1, cards.count)))
        }

        // The pieces: swipe sideways between them.
        TabView(selection: $index) {
          ForEach(Array(cards.enumerated()), id: \.element.key) { offset, c in
            let shown = offset == i ? min(photoIndex, c.photos.count - 1) : 0
            ZStack(alignment: .topLeading) {
              Color.black
              LoadingPhoto(url: c.photos[shown].url)
                .onTapGesture { viewer = shown }
              HStack(spacing: 6) {
                if c.isAnswered { pill("Answered", .green) }
                if c.photos.count > 1 { pill("\(shown + 1) / \(c.photos.count) photos of this piece", .gray) }
              }
              .padding(8)
            }
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .padding(.horizontal, 2)
            .tag(offset)
          }
        }
        .tabViewStyle(.page(indexDisplayMode: .never))
        .frame(height: 420)

        if card.photos.count > 1 {
          ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
              ForEach(Array(card.photos.enumerated()), id: \.element.id) { n, p in
                ZStack(alignment: .topTrailing) {
                  LoadingPhoto(url: p.url, fill: true)
                    .frame(width: 64, height: 64)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                    .overlay(RoundedRectangle(cornerRadius: 8).stroke(n == photoIndex ? Color.accentColor : .clear, lineWidth: 2))
                    .onTapGesture { photoIndex = n }
                  Button {
                    Task { await persist(card.photos.filter { $0.id != p.id }.map(\.id), draft, clear: [card.key]) }
                  } label: {
                    Image(systemName: "xmark").font(.system(size: 10, weight: .bold)).foregroundStyle(.white)
                      .padding(5).background(.black.opacity(0.55), in: Circle())
                  }
                  .accessibilityLabel("Not the same piece")
                  .disabled(saving)
                }
              }
            }
          }
        }

        answerForm(card: card, draft: draft, at: i)
      }
      .padding(16)
    }
    .background(Color(.systemGroupedBackground))
    .onChange(of: index) { new in
      // Leaving a piece with unsaved typing saves it, like the web page.
      let old = lastIndex
      lastIndex = new
      photoIndex = 0
      error = nil
      if let p = cards[safe: new]?.photos.first { AlbumProgress.setPiece(linkId, p.id) }
      if let left = cards[safe: old], old != new {
        let dl = draftFor(left)
        if AlbumReviewRules.isDirty(left, dl) {
          Task { await persist(left.photos.map(\.id), dl, clear: [left.key]) }
        }
      }
    }
  }

  private func pill(_ text: String, _ tint: Color) -> some View {
    Text(text).font(.caption2.weight(.semibold))
      .padding(.horizontal, 8).padding(.vertical, 3)
      .background(tint.opacity(0.85), in: Capsule())
      .foregroundStyle(.white)
  }

  @ViewBuilder
  private func answerForm(card: AlbumCard, draft: AlbumDraft, at i: Int) -> some View {
    let dirty = AlbumReviewRules.isDirty(card, draft)
    VStack(alignment: .leading, spacing: 14) {
      Text("Spinning · कताई").font(.subheadline.weight(.semibold))
      HStack(spacing: 8) {
        ForEach(AlbumReviewRules.spinning, id: \.value) { s in
          let on = draft.spinning == s.value
          Button {
            var d2 = draft
            d2.spinning = on ? nil : s.value
            edit(card, d2)
          } label: {
            VStack(spacing: 2) {
              Text(s.label).font(.subheadline.weight(.medium))
              Text(s.hint).font(.caption2).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity).padding(.vertical, 8)
            .background(on ? Color.accentColor.opacity(0.12) : Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(on ? Color.accentColor : Color(.separator), lineWidth: on ? 2 : 1))
          }
          .buttonStyle(.plain)
        }
      }
      priceRange("Wholesale ₹ per piece · थोक", draft.wholesaleMin, draft.wholesaleMax) { lo, hi in
        var d2 = draft; d2.wholesaleMin = lo; d2.wholesaleMax = hi; edit(card, d2)
      }
      priceRange("Retail ₹ per piece · खुदरा", draft.retailMin, draft.retailMax) { lo, hi in
        var d2 = draft; d2.retailMin = lo; d2.retailMax = hi; edit(card, d2)
      }
      TextField("Note (optional)", text: Binding(
        get: { draft.note },
        set: { var d2 = draft; d2.note = String($0.prefix(1000)); edit(card, d2) }), axis: .vertical)
        .lineLimit(2...5)
        .textFieldStyle(.roundedBorder)
      if let error { Text(error).font(.footnote).foregroundStyle(.red) }
      Button {
        Task {
          let ok = dirty ? await persist(card.photos.map(\.id), draft, clear: [card.key]) : true
          if ok {
            lastIndex = AlbumReviewRules.nextUnanswered(cards, from: i) ?? min(i + 1, cards.count - 1)
            withAnimation { index = lastIndex }
          }
        }
      } label: {
        Text(saving ? "Saving…" : "Save & next").frame(maxWidth: .infinity)
      }
      .buttonStyle(.borderedProminent)
      .controlSize(.large)
      .disabled(saving)
      if i > 0 {
        Button {
          let prev = cards[i - 1]
          // Keep whichever answer exists, the previous piece's first.
          let use = prev.isAnswered ? AlbumReviewRules.draft(of: prev.answer) : (dirty || card.isAnswered ? draft : draftFor(prev))
          Task {
            if await persist(prev.photos.map(\.id) + card.photos.map(\.id), use, clear: [prev.key, card.key]) {
              lastIndex = i - 1
              index = i - 1
            }
          }
        } label: {
          Text("Same piece as previous").frame(maxWidth: .infinity)
        }
        .buttonStyle(.bordered)
        .controlSize(.large)
        .disabled(saving)
      }
    }
    .padding(16)
    .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12))
  }

  private func priceRange(_ label: String, _ lo: String, _ hi: String, _ change: @escaping (String, String) -> Void) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(label).font(.subheadline.weight(.semibold))
      HStack(spacing: 8) {
        TextField("₹ From", text: Binding(get: { lo }, set: { change(AlbumReviewRules.digits($0), hi) }))
          .keyboardType(.numberPad).textFieldStyle(.roundedBorder)
        Text("to").font(.footnote).foregroundStyle(.secondary)
        TextField("₹ To", text: Binding(get: { hi }, set: { change(lo, AlbumReviewRules.digits($0)) }))
          .keyboardType(.numberPad).textFieldStyle(.roundedBorder)
      }
    }
  }

  // MARK: state

  private func draftFor(_ card: AlbumCard) -> AlbumDraft {
    drafts[card.key] ?? AlbumProgress.draft(linkId, card.key) ?? AlbumReviewRules.draft(of: card.answer)
  }

  private func edit(_ card: AlbumCard, _ d: AlbumDraft) {
    drafts[card.key] = d
    AlbumProgress.setDraft(linkId, card.key, AlbumReviewRules.isDirty(card, d) ? d : nil)
  }

  @MainActor
  private func load() async {
    do {
      let fresh = try await PartnerAPI.shared.albumReview(linkId: linkId)
      detail = fresh
      loadError = nil
      if !started {
        // Back where they left off (by photo), else the first unanswered piece.
        started = true
        let at = AlbumReviewRules.startIndex(fresh.cards ?? [], photoId: AlbumProgress.piece(linkId))
        lastIndex = at
        index = at
      }
    } catch {
      if detail == nil { loadError = error.localizedDescription }
    }
  }

  @MainActor
  private func persist(_ ids: [String], _ d: AlbumDraft, clear: [String]) async -> Bool {
    saving = true
    error = nil
    defer { saving = false }
    do {
      let fresh = try await PartnerAPI.shared.saveAlbumCard(linkId: linkId, body: AlbumReviewRules.body(ids, d))
      for k in clear {
        drafts.removeValue(forKey: k)
        AlbumProgress.setDraft(linkId, k, nil)
      }
      detail = fresh
      flash = "Saved"
      Task { try? await Task.sleep(nanoseconds: 1_200_000_000); flash = nil }
      return true
    } catch {
      self.error = error.localizedDescription
      return false
    }
  }
}

private struct AlbumPhotoViewer: View {
  let urls: [String]
  @Environment(\.dismiss) private var dismiss
  @State private var index: Int

  init(urls: [String], start: Int) {
    self.urls = urls
    _index = State(initialValue: max(0, min(start, urls.count - 1)))
  }

  var body: some View {
    ZStack(alignment: .topTrailing) {
      Color.black.ignoresSafeArea()
      TabView(selection: $index) {
        ForEach(urls.indices, id: \.self) { n in
          LoadingPhoto(url: urls[n]).tag(n)
        }
      }
      .tabViewStyle(.page)
      Button { dismiss() } label: {
        Image(systemName: "xmark").font(.system(size: 15, weight: .semibold)).foregroundStyle(.white)
          .padding(9).background(.black.opacity(0.45), in: Circle())
      }
      .padding(16)
    }
  }
}

private extension Array {
  subscript(safe i: Int) -> Element? { indices.contains(i) ? self[i] : nil }
}
