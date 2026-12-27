(function () {
  "use strict";

  const titleDefaultSvg = document.querySelector(
    "#sI1XGe > div.naW5gc.uZekje > svg",
  );
  const titleContainerElement = document.querySelector(
    "#sI1XGe > div.naW5gc.uZekje",
  );

  if (!titleDefaultSvg || !titleContainerElement) {
    console.log(
      "Google Title Logo Changer don't support this google page, some element not found.",
    );
    return;
  }

  let customTitle = "";
  const LOCAL_STORAGE_KEY = "custom_title";

  function saveCustomTitle() {
    localStorage.setItem(LOCAL_STORAGE_KEY, customTitle);
  }

  function setTitle(new_title) {
    customTitle = new_title ?? "";
    saveCustomTitle();
  }

  function setTitleWithPrompt() {
    setTitle(prompt("Type a new title? empty to default.", customTitle));
  }

  function loadCustomTitle() {
    setTitle(localStorage.getItem(LOCAL_STORAGE_KEY));
  }

  function updateCustomTitleElement() {
    let customTitleElement = document.querySelector("#custom_title");

    if (customTitle == "") {
      titleDefaultSvg.style.display = "unset";
      if (customTitleElement) customTitleElement.remove();
      return;
    }

    titleDefaultSvg.style.display = "none";

    if (customTitleElement) {
      customTitleElement.innerText = customTitle;
      return;
    }

    customTitleElement = document.createElement("h1");
    customTitleElement.id = "custom_title";
    customTitleElement.style.fontSize = "5rem";
    customTitleElement.style.color = "white";
    customTitleElement.innerText = customTitle;

    titleContainerElement.appendChild(customTitleElement);
  }

  function changeCustomTitle() {
    setTitleWithPrompt();
    updateCustomTitleElement();
  }

  function cleanup() {
    titleContainerElement.removeEventListener("click", changeCustomTitle);
  }
  if (typeof onCleanup === "function") onCleanup(cleanup);

  titleContainerElement.addEventListener("click", changeCustomTitle);
  loadCustomTitle();
  updateCustomTitleElement();
})();
