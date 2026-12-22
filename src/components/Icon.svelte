<script lang="ts" module>
  export type IconName =
    | 'back'
    | 'clear'
    | 'close'
    | 'compose'
    | 'copy'
    | 'menu'
    | 'note'
    | 'pin'
    | 'search'
    | 'settings'
    | 'text'
    | 'trash'
    | 'unpin';
</script>

<script lang="ts">
  let { name, size = 24 }: { name: IconName; size?: number } = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="1.9"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#if name === 'back'}
    <path d="M15 5l-7 7 7 7" />
  {:else if name === 'clear'}
    <circle cx="12" cy="12" r="9" fill="currentColor" stroke="none" />
    <path class="cut" d="M9 9l6 6M15 9l-6 6" />
  {:else if name === 'close'}
    <path d="M6 6l12 12M18 6L6 18" />
  {:else if name === 'compose'}
    <path d="M12 4H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-5" />
    <path d="M18.4 3.6a1.7 1.7 0 0 1 2.4 2.4L13 13.8l-3.2.8.8-3.2z" />
  {:else if name === 'copy'}
    <rect x="8.5" y="8.5" width="12" height="12" rx="2.5" />
    <path d="M15.5 5.5V5A1.5 1.5 0 0 0 14 3.5H5A1.5 1.5 0 0 0 3.5 5v9A1.5 1.5 0 0 0 5 15.5h.5" />
  {:else if name === 'menu'}
    <path d="M4 7h16M4 12h16M4 17h16" />
  {:else if name === 'note'}
    <rect x="4.5" y="3.5" width="15" height="17" rx="3" />
    <path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4" />
  {:else if name === 'pin' || name === 'unpin'}
    <path d="M9 4h6M10 4v5.5L7 13v1.5h10V13l-3-3.5V4M12 14.5V20" />
    {#if name === 'unpin'}
      <path d="M4 4l16 16" />
    {/if}
  {:else if name === 'search'}
    <circle cx="11" cy="11" r="6.5" />
    <path d="M16 16l4.5 4.5" />
  {:else if name === 'settings'}
    <circle cx="12" cy="12" r="8.9" stroke-width="2.6" stroke-linecap="butt" stroke-dasharray="3.495" />
    <circle cx="12" cy="12" r="6.9" />
    <circle cx="12" cy="12" r="2.5" />
  {:else if name === 'text'}
    <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />
  {:else if name === 'trash'}
    <path d="M4.5 6.5h15M9.5 6.5V5A1.5 1.5 0 0 1 11 3.5h2A1.5 1.5 0 0 1 14.5 5v1.5" />
    <path d="M6.5 6.5l.8 11.7a2.5 2.5 0 0 0 2.5 2.3h4.4a2.5 2.5 0 0 0 2.5-2.3l.8-11.7M10 10.5v6M14 10.5v6" />
  {/if}
</svg>

<style>
  svg {
    display: block;
    flex: none;
  }

  .cut {
    stroke: var(--field);
  }
</style>
