// Language: saved choice, else the browser's; both languages are in the page and CSS hides the other one.
(function () {
  var root = document.documentElement;
  var titles = { cs: "remio – úkoly, připomínky a poznámky na vlastním serveru", en: "remio – tasks, reminders and notes on your own server" };
  function saved() { try { return localStorage.getItem("remio-lang"); } catch (e) { return null; } }
  function setLang(lang, save) {
    root.lang = lang;
    document.title = titles[lang];
    document.querySelectorAll("[data-label-" + lang + "]").forEach(function (el) { el.setAttribute("aria-label", el.getAttribute("data-label-" + lang)); });
    document.querySelectorAll(".seg button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.lang === lang)); });
    if (save) try { localStorage.setItem("remio-lang", lang); } catch (e) {}
  }
  var initial = saved() || ((navigator.language || "").toLowerCase().indexOf("cs") === 0 || (navigator.language || "").toLowerCase().indexOf("sk") === 0 ? "cs" : "en");
  root.lang = initial; // before first paint, so the other language never flashes

  document.addEventListener("DOMContentLoaded", function () {
    setLang(initial, false);
    document.querySelectorAll(".seg button").forEach(function (b) {
      b.addEventListener("click", function () { setLang(b.dataset.lang, true); });
    });

    var copy = document.querySelector(".copy");
    if (copy) {
      var timer;
      copy.addEventListener("click", function () {
        var text = document.querySelector(".term pre").innerText
          .split("\n").filter(function (l) { return l.indexOf("$ ") === 0; })
          .map(function (l) { return l.slice(2); }).join("\n");
        navigator.clipboard.writeText(text).then(function () {
          copy.classList.add("done");
          clearTimeout(timer);
          timer = setTimeout(function () { copy.classList.remove("done"); }, 1600);
        });
      });
    }
  });
})();
