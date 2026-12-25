/**
 * A browser mounts only the page it shows. The router can't say so: its plain navigators call every
 * nested page unfocused.
 */
export const usePageFocused = () => true;
