import type {
  ApplyFinanceBudgetStartInput,
  ConfirmFinanceOpeningStatementInput,
  FinanceAttentionSnapshot,
  FinanceBudgetStartPolicy,
  FinanceBudgetStartPreview,
  FinanceDecisionDecline,
  FinanceEvidenceRefresh,
  FinanceMonthClose,
  FinanceMonthCloseReceipt,
  FinanceOpeningPosition,
  FinanceOpeningStatement,
  FinancePersonFacts,
  FinanceStatedDecisionsResult,
  FinanceStatedDecisionUndo,
  PrepareFinanceEvidenceRefreshInput,
  PreviewFinanceBudgetStartInput,
  RecordFinanceMonthCloseInput,
  RecordFinanceStatedDecisionsInput,
  SetFinancePersonFactsInput,
  UndoFinanceStatedDecisionInput,
} from "@personal-os/domain";
import type { FinanceRequest } from "./finances.js";
export function createFinanceAttentionApi(request: FinanceRequest) {
  const path = "/v1/finances";
  return {
    /** Agent only: records categories the person stated for unverified historical changes. */
    recordFinanceStatedDecisions(
      input: RecordFinanceStatedDecisionsInput,
    ): Promise<FinanceStatedDecisionsResult> {
      return request(`${path}/stated-decisions`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    /** Agent with finances:execute, or the signed-in owner: exact undo of a stated decision. */
    undoFinanceStatedDecision(
      decisionId: string,
      input: UndoFinanceStatedDecisionInput,
    ): Promise<FinanceStatedDecisionUndo> {
      return request(`${path}/stated-decisions/${encodeURIComponent(decisionId)}/undo`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    /** Commitments and protection floor, with source, basis and any open question. */
    getFinancePersonFacts(): Promise<FinancePersonFacts> {
      return request(`${path}/person-facts`);
    },
    /** Read current facts first; update with expectedRevision. Agent basis estimates stay qualified; only authenticated owner confirmation resolves questions. */
    setFinancePersonFacts(input: SetFinancePersonFactsInput): Promise<FinancePersonFacts> {
      return request(`${path}/person-facts`, { method: "PUT", body: JSON.stringify(input) });
    },
    /** A month's recorded close or everything blocking it; omit month for last month. */
    getFinanceMonthClose(month?: string): Promise<FinanceMonthClose> {
      return request(`${path}/budget/close${month ? `?${new URLSearchParams({ month })}` : ""}`);
    },
    /** Close or reopen exactly the selection `getFinanceMonthClose` returned. */
    recordFinanceMonthClose(
      input: RecordFinanceMonthCloseInput,
    ): Promise<FinanceMonthCloseReceipt> {
      return request(`${path}/budget/close`, { method: "POST", body: JSON.stringify(input) });
    },
    getFinanceAttention(): Promise<FinanceAttentionSnapshot> {
      return request(`${path}/attention`);
    },
    getFinanceBudgetStart(): Promise<FinanceBudgetStartPolicy | null> {
      return request(`${path}/budget-start`);
    },
    getFinanceBudgetStartPreview(id: string): Promise<FinanceBudgetStartPreview> {
      return request(`${path}/budget-start/previews/${encodeURIComponent(id)}`);
    },
    previewFinanceBudgetStart(
      input: PreviewFinanceBudgetStartInput,
    ): Promise<FinanceBudgetStartPreview> {
      return request(`${path}/budget-start/previews`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    /** Owner session only; an agent token is refused whatever its scopes. */
    declineFinanceBudgetStartPreview(id: string): Promise<FinanceDecisionDecline> {
      return request(`${path}/budget-start/previews/${encodeURIComponent(id)}/decline`, {
        method: "POST",
        body: JSON.stringify({}),
      });
    },
    applyFinanceBudgetStart(
      input: ApplyFinanceBudgetStartInput,
    ): Promise<FinanceBudgetStartPolicy> {
      return request(`${path}/budget-start/approve`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    getFinanceOpeningPosition(month: string): Promise<FinanceOpeningPosition> {
      return request(`${path}/opening-position?${new URLSearchParams({ month })}`);
    },
    confirmFinanceOpeningStatement(
      input: ConfirmFinanceOpeningStatementInput,
    ): Promise<FinanceOpeningStatement> {
      return request(`${path}/opening-statements`, { method: "POST", body: JSON.stringify(input) });
    },
    prepareFinanceEvidenceRefresh(
      input: PrepareFinanceEvidenceRefreshInput,
    ): Promise<FinanceEvidenceRefresh> {
      return request(`${path}/evidence-refresh`, { method: "POST", body: JSON.stringify(input) });
    },
    getFinanceEvidenceRefresh(id: string): Promise<FinanceEvidenceRefresh> {
      return request(`${path}/evidence-refresh/${encodeURIComponent(id)}`);
    },
  };
}
