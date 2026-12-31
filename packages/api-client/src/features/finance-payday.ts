import {
  type AnswerFinancePaydayInput,
  type ChangeFinancePaydayInput,
  type FinancePayday,
  financePaydayResponseSchema,
} from "@personal-os/domain";
import type { FinanceRequest } from "./finances.js";

/** Payday: hold part of a paycheck that arrived for a goal. No call here moves money. */
export function createFinancePaydayApi(request: FinanceRequest) {
  const root = "/v1/finances/payday";
  const post = async (path: string, input: object): Promise<FinancePayday> =>
    financePaydayResponseSchema.parse(
      await request(`${root}/${path}`, { method: "POST", body: JSON.stringify(input) }),
    ).payday;
  return {
    async getFinancePayday(): Promise<FinancePayday> {
      return financePaydayResponseSchema.parse(await request(root)).payday;
    },
    answerFinancePayday: (input: AnswerFinancePaydayInput) => post("answer", input),
    /** The person moved a held amount themselves; Safe to spend stops subtracting it. */
    markFinancePaydayMoved: (input: ChangeFinancePaydayInput) => post("moved", input),
    /** Puts back a schedule nohmi corrected by itself. `id` is the income stream. */
    undoFinancePaydayCorrection: (input: ChangeFinancePaydayInput) => post("schedule/undo", input),
    undoFinancePaydayAnswer: (input: ChangeFinancePaydayInput) => post("undo", input),
  };
}
