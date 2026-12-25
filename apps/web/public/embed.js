/*
 * Avadhi status widget.
 *
 *   <script async src="https://avadhi.bearerop.in/embed.js" data-slug="your-page"></script>
 *
 * Puts the status widget where the script tag is. Options, as attributes:
 *   data-theme="light" | "dark"   fixed colours (default: follows the visitor's system)
 *   data-width="480px"            widest the widget may grow (default: 100% of its container)
 *
 * The widget runs in a frame, so it cannot read or change the page around it.
 */
(function () {
  var script = document.currentScript;
  if (!script) return;

  var slug = (script.getAttribute("data-slug") || "").trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return;

  var origin = new URL(script.src).origin;
  var theme = script.getAttribute("data-theme");
  var query = theme === "light" || theme === "dark" ? "?theme=" + theme : "";

  var frame = document.createElement("iframe");
  frame.src = origin + "/embed/" + slug + query;
  frame.title = "Service status";
  frame.loading = "lazy";
  frame.setAttribute("scrolling", "no");
  frame.style.cssText =
    "display:block;width:100%;border:0;background:transparent;color-scheme:normal;height:220px;max-width:" +
    (script.getAttribute("data-width") || "100%");

  script.parentNode.insertBefore(frame, script);

  window.addEventListener("message", function (event) {
    if (event.origin !== origin || event.source !== frame.contentWindow) return;
    var data = event.data;
    if (!data || data.type !== "avadhi:status-height") return;
    var height = Number(data.height);
    if (height > 0 && height < 5000) frame.style.height = height + "px";
  });
})();
