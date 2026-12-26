const collapse = document.querySelector("#collapse");
const panels = [...document.querySelectorAll(".fold")];
function update() {
  collapse.hidden = !panels.some((panel) => panel.open);
}
for (const panel of panels) panel.addEventListener("toggle", update);
for (const el of document.querySelectorAll(".jump")) {
  el.addEventListener("click", (ev) => {
    const panel = document.getElementById(el.hash.slice(1));
    if (!panel) return;
    ev.preventDefault();
    panel.open = true;
    panel.querySelector("summary").focus({ preventScroll: true });
    panel.scrollIntoView({ block: "start" });
  });
}
collapse.addEventListener("click", () => {
  for (const panel of document.querySelectorAll("details[open]")) panel.open = false;
  document.querySelector(".jump").focus({ preventScroll: true });
  window.scrollTo(0, 0);
});
update();

document.querySelector("#refresh").addEventListener("click", () => {
  if (location.protocol !== "https:" || !document.querySelector('meta[name="briefing-published"]'))
    return window.location.reload();
  const url = new URL(location.href);
  url.search = `?v=${Date.now()}`;
  location.replace(url.href);
});
