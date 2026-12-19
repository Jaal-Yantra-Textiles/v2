/**
 * The boot screen from index.html, as a component. Its CSS (`.jyt-boot*`)
 * lives in index.html's <style>, so it is there before any app code loads.
 *
 * Shown in three places, so a page opens under ONE loading look instead of
 * three (boot screen → blank white flash → a different skeleton, #2922):
 * 1. index.html, while the app code downloads;
 * 2. the router's fallback, while the first page's own code downloads;
 * 3. a page's loading state, while its data arrives (the album review page).
 */
export const BootScreen = () => (
  <div className="jyt-boot" role="status" aria-label="Loading">
    <div className="jyt-boot__mark">
      <span className="jyt-boot__dot" />
      Loading…
    </div>
    <div className="jyt-boot__bar" style={{ height: 24, width: "60%" }} />
    <div className="jyt-boot__bar" style={{ height: 14, width: "85%" }} />
    <div className="jyt-boot__bar" style={{ flex: 1, maxHeight: "58vh", minHeight: 260 }} />
    <div className="jyt-boot__bar" style={{ height: 96 }} />
  </div>
)
