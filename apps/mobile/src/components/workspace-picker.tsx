import { type ComponentRef, type PropsWithChildren, useRef } from "react";
import { useWindowDimensions, View } from "react-native";
import {
  DropdownButtonFace,
  DropdownButtons,
  type DropdownGroup,
  DropdownLine,
  DropdownRowFace,
  DropdownSurface,
  dropdownPad,
  hasPictures,
  inButtons,
} from "./dropdown";

/** Where one item is in the window. */
export type ItemPlace = { x: number; y: number; width: number; height: number };
type OnPlace = (id: string, place: ItemPlace) => void;

function Cell({
  id,
  grow,
  onPlace,
  children,
}: PropsWithChildren<{ id: string; grow: boolean; onPlace: OnPlace }>) {
  const view = useRef<ComponentRef<typeof View>>(null);
  return (
    <View
      ref={view}
      testID={`place-${id}`}
      onLayout={() =>
        view.current?.measureInWindow((x, y, width, height) => onPlace(id, { x, y, width, height }))
      }
      style={grow && { flex: 1 }}
    >
      {children}
    </View>
  );
}

/**
 * The workspace menu while the name is held: the same items as the menu a tap opens, without a touch
 * of their own. The header owns the finger that slides over them.
 */
export function WorkspacePicker({
  groups,
  hovered,
  onPlace,
}: {
  groups: readonly DropdownGroup[];
  /** The item under the finger. */
  hovered: string | null;
  onPlace: OnPlace;
}) {
  const { fontScale } = useWindowDimensions();
  return (
    <DropdownSurface style={{ padding: dropdownPad }}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {groups.map((group, index) => {
          const buttons = inButtons(group, fontScale);
          const cells = group.items.map((item) => (
            <Cell key={item.id} id={item.id} grow={buttons} onPlace={onPlace}>
              {buttons ? (
                <DropdownButtonFace item={item} lit={hovered ? hovered === item.id : !!item.here} />
              ) : (
                <DropdownRowFace
                  item={item}
                  pictured={hasPictures([group])}
                  lit={hovered === item.id}
                />
              )}
            </Cell>
          ));
          return (
            <View key={group.id}>
              {index > 0 && <DropdownLine />}
              {buttons ? <DropdownButtons>{cells}</DropdownButtons> : cells}
            </View>
          );
        })}
      </View>
    </DropdownSurface>
  );
}
