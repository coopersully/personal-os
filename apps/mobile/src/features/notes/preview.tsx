import type { RefObject } from "react";
import type { ViewInstance } from "react-native";

/** A finger has no way to point at a link without following it. */
export const LinkPreview = (_props: { root: RefObject<ViewInstance | null> }) => null;
