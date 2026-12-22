/**
 * LIJENI DIO RADNE POVRSINE: rezultat, popravak, primjer i izvoz.
 *
 * Nista odavde ne treba prije nego postoji rezultat, a do 2026-12-22 je sve islo u pocetni graf
 * rute `/rad/`: gumb za ucitavanje rada postajao je upotrebljiv tek kad se skine i izvede kod
 * ekrana koji korisnik jos nije mogao otvoriti. Dohvaca ga `result-parts-loader.ts`, unaprijed cim
 * korisnik posegne za datotekom, pa prva analiza na njega u pravilu ne ceka.
 *
 * JEDAN objekt, a ne popis izvoza: potrosac (`app.ts`) ga drzi u jednoj varijabli, pa je iz poziva
 * `RP.ime(...)` vidljivo da kod dolazi iz lijenog dijela. Staticki uvoz ovog modula bilo gdje u
 * grafu ulaza vraca sve natrag u pocetni paket; gard: `tests/rad-pocetni-paket.test.ts`.
 */
import { DEMO_VARIANTS, demoResult } from './demo-results';
import { VERDICT_BADGE, existenceCellHtml, existenceEventProps, summarizeVerification, restoreVerificationFocus } from '../citations/verify-badges';
import { buildSourceCheckHtml } from './source-check-view';
import { buildTeaser, redactParagraphQuotes } from '../report/report';
import { KIND_LABELS_HR, KIND_DOCUMENT_WIDE } from '../tools/typo-lint';
import { SUBMISSION_LABELS_HR } from '../audits/submission-lint';
import { GRAMMAR_KIND_LABELS } from '../audits/grammar-hr-labels';
import { procedureStatus, submissionGateHtml } from './submission-gate-view';
import { buildStandaloneReport } from './standalone-report';
import { repairedReportLabel, showRepairedReport } from './repaired-report';
import { renderDeadlineReminderToggleIfAvailable } from './deadline-reminder-toggle';
import { addFpzgProcedure } from '../submission/fpzg-procedure';
import { renderRepairPanel, advancedFormFor, DEEP_TOGGLE_HTML, DEEP_CAPABLE, buildRepairItemList, buildRepairPanelHandle } from './repair-panel';
import { serverRepairRequest } from './server-repair-request';
import { bindRepairWorkflow } from './repair-workflow-binding';
import { recoveryFor } from '../repair/recovery-policy';
import { renderRepairRecovery } from './repair-recovery-view';
import { verifiedOutcomeFrom } from '../repair/repair-outcome-verified';
import { repairOutcomeHtml, outcomeSentenceHtml } from './results/repair-outcome-view';
import { renderRepairLedgerModal } from './repair-price-slider';
import { collectAllPreviewFlags } from '../preview/preview-anchors';
import { resultReadiness, repairCeiling } from './result-readiness';
import { buildVisualResultModel } from './results/visual-result-model';
import { isGeneralRepairEntry, renderResultsCockpit, resultAnalysisKey } from './results/results-cockpit';
import { buildDocumentDnaModel } from '../results/document-dna-model';
import { opportunityContextFor, trackRepairResultOk } from '../analytics/repair-result';
import { buildExactEvidence } from './results/exact-evidence';
import { buildRepairOutlook } from './results/repair-outlook';
import { availableSections, currentRepairOffer, hasRepairTarget } from './results/repair-offer';
import { detectPassRegressions, dropStaleFieldRegressions, splitTemplateFillRegressions, tocFieldWillRefresh } from '../analysis/repair-regression';
import { summarizeRepairOutcome } from '../repair/repair-outcome';
import { scoringChangeNote } from './scoring-change-note';
import { pickTargetItem } from './repair-items';
import { buildAllRepairableItems, splitSeparateConsentItems } from './repair-item-assembly';
import { ensureTemplatesHeavy, selectTemplate } from '../title-pages/template-loader';
import { buildLektaResult } from '../integrations/lekta-result';
import { renderTextItemsSection } from './repair-text-section';
import { buildCorpusConsentRow } from './corpus-consent-row';
import { deskItems } from './results/desk-model';
import { repairDoneHtml, repairDoneModel } from './results/repair-done';
import { SERVER_DELIVERY_PENDING_HTML, labelLookup, renderServerRepairDelivery, serverNoChangeSummaryHtml, serverRepairReportHtml } from './server-repair-delivery';
import { imaPonuduPopravka, razlogBezPopravka, renderRepairEmpty } from './repair-empty';
import { mountMentorTasks } from './results/mentor-tasks';
// Stilovi istog dijela; u pocetnom paketu blokirali su prvo crtanje stranice.
import './repair-panel.css';
import '../preflight/preflight-panel.css';
import './referral-share-section.css';

export const resultParts = {
  mountMentorTasks,
  DEMO_VARIANTS, demoResult,
  VERDICT_BADGE, existenceCellHtml, existenceEventProps, summarizeVerification, restoreVerificationFocus,
  buildSourceCheckHtml,
  buildTeaser, redactParagraphQuotes,
  KIND_LABELS_HR, KIND_DOCUMENT_WIDE,
  SUBMISSION_LABELS_HR,
  GRAMMAR_KIND_LABELS,
  procedureStatus, submissionGateHtml,
  buildStandaloneReport,
  repairedReportLabel, showRepairedReport,
  renderDeadlineReminderToggleIfAvailable,
  addFpzgProcedure,
  renderRepairPanel, advancedFormFor, DEEP_TOGGLE_HTML, DEEP_CAPABLE, buildRepairItemList, buildRepairPanelHandle,
  serverRepairRequest,
  bindRepairWorkflow,
  recoveryFor,
  renderRepairRecovery,
  verifiedOutcomeFrom,
  repairOutcomeHtml, outcomeSentenceHtml,
  renderRepairLedgerModal,
  collectAllPreviewFlags,
  resultReadiness, repairCeiling,
  buildVisualResultModel,
  isGeneralRepairEntry, renderResultsCockpit, resultAnalysisKey,
  buildDocumentDnaModel,
  opportunityContextFor, trackRepairResultOk,
  buildExactEvidence,
  buildRepairOutlook,
  availableSections, currentRepairOffer, hasRepairTarget,
  detectPassRegressions, dropStaleFieldRegressions, splitTemplateFillRegressions, tocFieldWillRefresh,
  summarizeRepairOutcome,
  scoringChangeNote,
  pickTargetItem,
  buildAllRepairableItems, splitSeparateConsentItems,
  ensureTemplatesHeavy, selectTemplate,
  buildLektaResult,
  renderTextItemsSection,
  buildCorpusConsentRow,
  deskItems,
  repairDoneHtml, repairDoneModel,
  SERVER_DELIVERY_PENDING_HTML, labelLookup, renderServerRepairDelivery, serverNoChangeSummaryHtml, serverRepairReportHtml,
  imaPonuduPopravka, razlogBezPopravka, renderRepairEmpty,
};
export type ResultParts = typeof resultParts;
