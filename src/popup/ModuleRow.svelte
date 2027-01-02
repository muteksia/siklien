<script lang="ts">
  import type ModuleMeta from "../lib/module_meta";
  import {
    translate,
    type ResolvedLanguage,
    type TranslationKey,
  } from "../lib/i18n";

  interface Props {
    module: ModuleMeta;
    isDragging: boolean;
    dragDisabled: boolean;
    offsetY: number;
    onDragStart: (e: PointerEvent, id: string) => void;
    onDragMove: (e: PointerEvent) => void;
    onDragEnd: () => void;
    reorderModule: (id: string, direction: -1 | 1) => void;
    onToggle: (id: string) => void;
    onRemove: (id: string) => void;
    hotSwapVisible: boolean;
    hotSwapActive: boolean;
    hotSwapPending: boolean;
    onHotSwapToggle: (id: string) => void;
    resolvedLanguage: ResolvedLanguage;
  }

  let {
    module,
    isDragging,
    dragDisabled,
    offsetY,
    onDragStart,
    onDragMove,
    onDragEnd,
    reorderModule,
    onToggle,
    onRemove,
    hotSwapVisible,
    hotSwapActive,
    hotSwapPending,
    onHotSwapToggle,
    resolvedLanguage,
  }: Props = $props();

  function t(key: TranslationKey, values?: Record<string, string | number>) {
    return translate(resolvedLanguage, key, values);
  }

  /** Scrolls overflowing module names horizontally on hover. */
  function marquee(container: HTMLElement) {
    const text = container.firstElementChild as HTMLElement;
    let animation: Animation | null = null;

    const start = () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const overflow = text.scrollWidth - container.clientWidth;
      if (overflow <= 0) return;

      animation?.cancel();
      animation = text.animate(
        [
          { transform: "translateX(0)" },
          { transform: `translateX(-${overflow}px)` },
        ],
        {
          duration: Math.min(overflow * 25, 6000),
          delay: 400,
          fill: "forwards",
          easing: "linear",
        },
      );
    };

    const stop = () => {
      animation?.cancel();
      animation = null;
    };

    container.addEventListener("mouseenter", start);
    container.addEventListener("mouseleave", stop);

    return () => {
      container.removeEventListener("mouseenter", start);
      container.removeEventListener("mouseleave", stop);
      animation?.cancel();
    };
  }
</script>

<li
  class="relative flex h-10 items-center gap-2 px-1 {isDragging
      ? 'z-10 bg-surface-raised'
    : 'transition-transform duration-150'}"
  style="transform: translateY({offsetY}px)"
>
  <button
    type="button"
    class="flex h-9 shrink-0 touch-none items-center justify-center rounded text-muted hover:bg-surface-raised hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 {dragDisabled
      ? 'cursor-not-allowed'
      : 'cursor-grab active:cursor-grabbing'}"
    aria-label={t("reorderModule", { name: module.name })}
    title={t("reorderTitle")}
    disabled={dragDisabled}
    onclick={() => reorderModule(module.id, -1)}
    onkeydown={(event) => {
      if (event.key === "ArrowUp") {
        event.preventDefault();
        reorderModule(module.id, -1);
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        reorderModule(module.id, 1);
      }
    }}
    onpointerdown={(e) => onDragStart(e, module.id)}
    onpointermove={onDragMove}
    onpointerup={onDragEnd}
    onpointercancel={onDragEnd}
  >
    <svg
      class="h-3.5 w-3.5 fill-none stroke-current stroke-2"
      viewBox="0 0 24 24"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="M4 9h16M4 15h16" />
    </svg>
  </button>

  <label
    class="flex h-9 shrink-0 cursor-pointer items-center justify-center rounded"
  >
    <input
      type="checkbox"
      checked={module.active}
      onchange={() => onToggle(module.id)}
      aria-label={module.active
        ? t("deactivateModule", { name: module.name })
        : t("activateModule", { name: module.name })}
      class="module-checkbox sr-only"
    />
    <span class="flex h-4 w-4 items-center justify-center rounded border border-line bg-surface text-active">
      {#if module.active}
        <svg
          class="h-3 w-3 fill-none stroke-current stroke-2"
          viewBox="0 0 24 24"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      {/if}
    </span>
  </label>

  <svg
    class="h-4 w-4 shrink-0"
    viewBox="0 0 1024 1024"
    aria-hidden="true"
  >
    <path
      class="fill-active"
      d="M0 395.597 L1024 395.597 L1024 814.318 C1024 892.345 960.747 955.597 882.721 955.597 L141.279 955.597 C63.253 955.597 0 892.345 0 814.318 Z"
    />
    <path
      class="fill-active"
      d="M141.279 68.403 L370.727 68.403 C448.254 68.403 511.298 130.879 512 208.403 L512 208.403 L884 208.403 C961.32 208.403 1024 271.083 1024 348.403 L1024 348.403 L0 348.403 L0 209.682 C0 131.655 63.253 68.403 141.279 68.403 Z"
    />
  </svg>

  <span
    class="h-1.5 w-1.5 shrink-0 rounded-full {module.active ? 'bg-active' : 'bg-muted'}"
    aria-hidden="true"
  ></span>

  <div
    {@attach marquee}
    class="min-w-0 flex-1 overflow-hidden text-left text-base font-medium {module.active
      ? 'text-ink'
      : 'text-muted'}"
  >
    <span class="inline-block whitespace-nowrap">
      {module.name}
    </span>
  </div>

  {#if hotSwapVisible}
    <button
      type="button"
      disabled={hotSwapPending || !module.active}
      class="flex h-6 w-6 shrink-0 items-center justify-center rounded border transition-colors hover:cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 {hotSwapPending
        ? 'border-highlight/50 bg-highlight-soft text-highlight'
        : hotSwapActive
        ? 'border-highlight/50 bg-highlight-soft text-highlight hover:border-highlight'
        : 'border-line bg-surface text-muted hover:border-ink/40 hover:text-ink'}"
      aria-label={hotSwapPending
        ? t("changingHotSwap", { name: module.name })
        : hotSwapActive
          ? t("disableHotSwap", { name: module.name })
          : t("enableHotSwap", { name: module.name })}
      title={hotSwapActive
        ? t("disableHotSwapTitle")
        : t("enableHotSwapTitle")}
      onclick={() => onHotSwapToggle(module.id)}
    >
      <svg
        class="h-3.5 w-3.5 fill-none stroke-current stroke-2"
        viewBox="0 0 24 24"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        {#if hotSwapPending}
          <path d="M12 3v3M12 18v3M3 12h3M18 12h3" />
        {:else}
          <path d="M20 11a8 8 0 1 1-2.34-5.66M20 4v7h-7" />
        {/if}
      </svg>
    </button>
  {/if}

  <button
    type="button"
    class="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-danger/30 bg-danger-soft text-danger transition-colors hover:border-danger/60 hover:cursor-pointer"
    aria-label={t("removeModule", { name: module.name })}
    onclick={() => onRemove(module.id)}
  >
    <svg
      class="h-2.5 w-2.5 fill-none stroke-current stroke-2"
      viewBox="0 0 24 24"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  </button>
</li>
