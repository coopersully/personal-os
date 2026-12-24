import { hasPictures } from "../../components/picture-screen";
import { FinancePaydayScreen } from "../../features/finances/payday";
import { PaydayPhone } from "../../features/finances/payday-phone";

export default hasPictures ? PaydayPhone : FinancePaydayScreen;
