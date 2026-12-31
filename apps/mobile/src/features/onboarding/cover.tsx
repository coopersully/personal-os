import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet } from "react-native";
import { useJustMade } from "./draft";
import { graphite } from "./scene";

/** Setup's own ground, from the moment an account is made until its setup is open. */
export function SetupCover() {
  return useJustMade() ? (
    <LinearGradient colors={graphite} style={StyleSheet.absoluteFill} />
  ) : null;
}
