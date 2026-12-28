(() => {
  const panels = [...document.querySelectorAll("main>section")],
    tabs = [...document.querySelectorAll("nav a")];
  function display() {
    const [id, key] = location.hash.slice(1).split("/");
    const selected = panels.find((x) => x.dataset.experiment === id) || panels[0];
    for (const panel of panels) panel.hidden = selected !== panel;
    for (const tab of tabs)
      if (tab.hash === "#" + selected.dataset.experiment) tab.setAttribute("aria-current", "page");
      else tab.removeAttribute("aria-current");
    const selector = selected.querySelector("select");
    if (selector) {
      selector.value = [...selector.options].some((o) => o.value === key) ? key : selector.options[0].value;
      for (const row of selected.querySelectorAll("[data-round]"))
        row.hidden = row.dataset.round !== selector.value;
    }
  }
  for (const el of panels)
    el.querySelector("select")?.addEventListener("change", (e) => {
      location.hash = el.dataset.experiment + "/" + e.target.value;
      display();
    });
  for (const tab of tabs)
    tab.addEventListener("click", (e) => {
      e.preventDefault();
      history.pushState(null, "", tab.hash);
      display();
    });
  window.addEventListener("hashchange", display);
  window.addEventListener("popstate", display);
  display();
})();
