/**
 * Scroll-to-top utilities for OwnerAddPropertyScreen's main step ScrollView.
 *
 * Kept dependency-free so mobile regression tests can exercise every step,
 * back, validation, draft, edit, and async-layout scroll path deterministically.
 */

/**
 * Scroll only the provided main ScrollView (or KeyboardAwareScrollView) to top (y=0).
 * Never targets nested horizontal controls or child lists.
 */
export function scrollScrollViewToTop(scrollView) {
  if (!scrollView) return false;
  let called = false;
  if (typeof scrollView.scrollTo === "function") {
    scrollView.scrollTo({ x: 0, y: 0, animated: false });
    called = true;
  }
  const responder =
    typeof scrollView.getScrollResponder === "function"
      ? scrollView.getScrollResponder()
      : null;
  if (responder && responder !== scrollView && typeof responder.scrollTo === "function") {
    responder.scrollTo({ x: 0, y: 0, animated: false });
    called = true;
  }
  return called;
}
