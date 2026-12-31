/**
 * Shows a field once the menu that asked for it is gone. A browser gives focus back to the menu's
 * button as it closes, which would take it from the field and end the typing.
 */
export const afterMenu = (show: () => void) => void setTimeout(show, 50);
