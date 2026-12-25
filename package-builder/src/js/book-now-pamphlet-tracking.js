import { trackBookNow } from "./book-now-tracking.js";

trackBookNow("book_now_pamphlet_view", { page_path: location.pathname });

document.addEventListener("click", (event) => {
  const link = event.target.closest?.("a[href='/book-now']");
  if (!link) return;
  trackBookNow("book_now_pamphlet_cta", { link_text: (link.textContent || "").trim(), page_path: location.pathname });
});
