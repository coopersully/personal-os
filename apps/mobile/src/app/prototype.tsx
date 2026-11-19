import { Redirect } from "expo-router";
import { PrototypeCatalog, prototypeEnabled } from "../features/prototype/catalog";

export default function PrototypeRoute() {
  return prototypeEnabled ? <PrototypeCatalog /> : <Redirect href="/" />;
}
