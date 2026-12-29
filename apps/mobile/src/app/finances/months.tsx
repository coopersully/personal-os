import { hasPictures } from "../../components/picture-screen";
import { MonthsPhone } from "../../features/finances/months";
import { MonthsWide } from "../../features/finances/months-wide";

export default hasPictures ? MonthsPhone : MonthsWide;
