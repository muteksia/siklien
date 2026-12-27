<script lang="ts">
  import type ModuleMeta from "../lib/module_meta";

  interface Props {
    module: ModuleMeta;
    isDragging: boolean;
    dragDisabled: boolean;
    offsetY: number;
    onDragStart: (e: PointerEvent, id: string) => void;
    onDragMove: (e: PointerEvent) => void;
    onDragEnd: () => void;
    onToggle: (id: string) => void;
    onRemove: (id: string) => void;
  }

  let {
    module,
    isDragging,
    dragDisabled,
    offsetY,
    onDragStart,
    onDragMove,
    onDragEnd,
    onToggle,
    onRemove,
  }: Props = $props();

  /** Scrolls overflowing module names horizontally on hover. */
  function marquee(container: HTMLElement) {
    const text = container.firstElementChild as HTMLElement;
    let animation: Animation | null = null;

    const start = () => {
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
  class="relative flex h-8 items-center gap-2 px-1 {isDragging
    ? 'z-10 bg-[#33333a]'
    : 'transition-transform duration-150'}"
  style="transform: translateY({offsetY}px)"
>
  <span
    class="flex h-5 w-4 shrink-0 touch-none items-center justify-center text-[#9a999e] {dragDisabled
      ? 'cursor-not-allowed opacity-40'
      : 'cursor-grab active:cursor-grabbing'}"
    role="button"
    tabindex="-1"
    aria-label="Drag module"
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
  </span>

  <label
    class="flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-[#4d4b56]"
  >
    <input
      type="checkbox"
      checked={module.active}
      onchange={() => onToggle(module.id)}
      class="sr-only"
    />
    {#if module.active}
      <svg
        class="h-2.5 w-2.5 fill-none stroke-current stroke-2 text-[#bcbdc2]"
        viewBox="0 0 24 24"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    {/if}
  </label>

  <svg
    class="h-4 w-4 shrink-0 fill-[#c0c0c5]"
    viewBox="0 0 1024 1024"
    aria-hidden="true"
  >
    <path
      d="M0 395.597 L1024 395.597 L1024 814.318 C1024 892.345 960.747 955.597 882.721 955.597 L141.279 955.597 C63.253 955.597 0 892.345 0 814.318 Z"
    />
    <path
      d="M141.279 68.403 L370.727 68.403 C448.254 68.403 511.298 130.879 512 208.403 L512 208.403 L884 208.403 C961.32 208.403 1024 271.083 1024 348.403 L1024 348.403 L0 348.403 L0 209.682 C0 131.655 63.253 68.403 141.279 68.403 Z"
    />
  </svg>

  <div
    {@attach marquee}
    class="min-w-0 flex-1 overflow-hidden text-left text-xs {module.active
      ? 'text-white'
      : 'text-[#9a999e] line-through'}"
  >
    <span class="inline-block whitespace-nowrap">
      {module.name}
    </span>
  </div>

  <button
    class="flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px] border border-[#673e42] bg-[#4c2f2f] text-[#dd7c7c] hover:bg-[#5a3838] hover:cursor-pointer"
    aria-label="Remove module"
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
