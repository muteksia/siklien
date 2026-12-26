import { mount } from "svelte";
import "../global.css";
import PopUp from "./PupUp.svelte";

const popup = mount(PopUp, {
  target: document.getElementById("popup")!,
});

export default popup;
