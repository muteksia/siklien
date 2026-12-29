<script lang="ts">
  import { captureMhtml, downloadMhtml } from "../lib/mhtml";

  let button = $state<HTMLButtonElement>();

  type ButtonType = {
    text: string;
    disabled: boolean;
    temp: boolean;
  };

  const BUTTON_TYPE_SNAPSHOT: ButtonType = {
    text: "Snapshot",
    disabled: false,
    temp: false,
  };

  const BUTTON_TYPE_WAIT: ButtonType = {
    text: "Wait",
    disabled: true,
    temp: false,
  };

  const BUTTON_TYPE_FAILED: ButtonType = {
    text: "failed",
    disabled: true,
    temp: true,
  };

  const BUTTON_TYPE_DONE: ButtonType = {
    text: "Done",
    disabled: true,
    temp: true,
  };

  function setButtonType(type: ButtonType) {
    if (!button) return;
    button.innerText = type.text;
    button.disabled = type.disabled;

    if (!type.temp) return;

    setTimeout(() => setButtonType(BUTTON_TYPE_SNAPSHOT), 3000);
  }

  function safeName(title: string): string {
    const clean = title
      .replace(/[\\/:*?"<>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return (clean || "page").slice(0, 60);
  }

  function timestamp(): string {
    return new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  }

  async function snapshot() {
    if (!button) return;

    setButtonType(BUTTON_TYPE_WAIT);

    try {
      const [tab] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });

      if (tab?.id === undefined) {
        throw new Error("Active tab not found.");
      }

      const data = await captureMhtml(tab.id);
      const filename = `${safeName(tab.title ?? "")} - ${timestamp()}.mhtml`;
      downloadMhtml(data, filename);

      setButtonType(BUTTON_TYPE_DONE);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      setButtonType(BUTTON_TYPE_FAILED);
      console.error(message);
    }
  }
</script>

<button
  class="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-xs font-medium text-ink transition-colors hover:bg-surface-raised"
  bind:this={button}
  onclick={async () => await snapshot()}
>
  Snapshot
</button>
