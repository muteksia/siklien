<script lang="ts">
  interface Props {
    size?: number;
  }

  let { size = 24 }: Props = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  aria-hidden="true"
>
  <rect width="24" height="24" rx="6" fill="var(--ui-accent)" />
  <path d="M7 8.5h10M7 12h6M7 15.5h8" stroke="var(--ui-canvas)" stroke-width="2" stroke-linecap="round" />
  <circle cx="17" cy="15.5" r="1.25" fill="var(--ui-highlight)" />
</svg>
