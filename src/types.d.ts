/** Replaced by Angular's define option using API_BASE_URL from the build environment. */
declare const __SNAP_COPY_API_BASE_URL__: string;

/** ISO UTC timestamp captured by the build launcher; null when the launcher is not used. */
declare const __SNAP_COPY_BUILD_TIMESTAMP__: string | null;

declare module '*.md' {
  const markdown: string;
  export default markdown;
}

// Optimus UI 2.1 exports Aura's CSS string as the default, but declares a named export.
declare module '@openng/optimus-ui-themes/aura/css' {
  const css: string;
  export default css;
}
