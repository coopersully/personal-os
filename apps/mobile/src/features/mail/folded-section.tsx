import type { PropsWithChildren } from "react";
import { View } from "react-native";
import { FoldTitle, useFold } from "../../components/fold";

/** One category of Mail's Overview, folded to its title and count until the person opens it. */
export function FoldedSection({
  id,
  title,
  count,
  children,
}: PropsWithChildren<{ id: string; title: string; count: number }>) {
  const fold = useFold(`personal-os.mail.${id}-open.v1`);
  return (
    <View style={{ gap: 10 }}>
      <FoldTitle title={title} aside={String(count)} fold={fold} />
      {fold.open && children}
    </View>
  );
}
