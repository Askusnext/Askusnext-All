import React, { useEffect, useRef, useState } from 'react';
import { Alert, Checkbox, Form, Input, Select, InputNumber, DatePicker, message, Spin, Upload } from 'antd';
import { WhatsAppOutlined, UploadOutlined } from '@ant-design/icons';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { api } from '../api/mockApi';
import { useMutation } from '../hooks';
import { saveOver } from '../lib/saveOver';
import { collectsDocumentsInline, renderTicketTypeFields } from '../components/TicketTypeForm';
import { PARTNER_TYPES, WORK_ITEM_TYPES, typeLabel } from '../components/workItemTypes';
import InsuranceCoverFields, { VEHICLE_TYPES, coversFor, fuelsFor, usagesFor, fromInsuranceDetails, toInsuranceDetails } from '../components/InsuranceCoverFields';
import VehicleDuplicateCheck from '../components/VehicleDuplicateCheck';
import { fromPreviousTicket, isBlank } from '../lib/previousTicket';
import { uploadWorkItemFile, type WorkItemFileKind } from '../api/workItemFiles';
import LoanDetailsFields, { fromLoan, toLoanDetails } from '../components/LoanDetailsFields';
import PartnerSelect from '../components/PartnerSelect';
import AssigneeSelect from '../components/AssigneeSelect';
import { isAdminRole } from '../access';
import { useAppSelector } from '../store';
import type {
  DailyActivityTicketData,
  GeneralTicketData,
  O2TaxiTicketData,
  SupportTicketData,
  Ticket,
  TicketType,
  VehicleTicket,
} from '../types';
import type { Dayjs } from 'dayjs';

const isCreditCard = (type: TicketType) => type === 'CCBillPayment' || type === 'CCSwipe';

// Insurance and loan work is time-bound; everyday work starts at Medium so that High keeps its meaning.
const defaultPriority = (type: TicketType) => (type === 'Insurance' || type === 'Loans' ? 'High' : 'Medium');

/** What a new insurance form starts with before anyone chooses. */
const FORM_DEFAULTS: Record<string, unknown> = { ncb: 0, insuranceStatus: 'Active', ownerType: 'Individual', planDurationYears: 1 };

const isDayjsLike = (v: unknown): v is Dayjs =>
  !!v && typeof v === 'object' && typeof (v as Dayjs).isValid === 'function' && typeof (v as Dayjs).format === 'function';

/** A draft keeps the raw, maybe-invalid form as-is. Dates are marked so they come back as Dayjs; file
 *  pickers hold File objects that cannot be saved to the database, so a draft is saved without them. */
function serializeDraftValues(vals: Record<string, any>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(vals)) {
    if (isDayjsLike(v)) out[k] = { __date: v.toISOString() };
    else if (Array.isArray(v) && v.some((f) => f && typeof f === 'object' && 'originFileObj' in f)) continue;
    else out[k] = v;
  }
  return out;
}

function deserializeDraftValues(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    out[k] = v && typeof v === 'object' && '__date' in (v as Record<string, unknown>) ? dayjs((v as { __date: string }).__date) : v;
  }
  return out;
}

export default function TicketFormPage() {
  const [form] = Form.useForm();
  const vehicleType = Form.useWatch('vehicleType', form) as string | undefined;
  const vehicleRegNo = Form.useWatch('vehicleRegNo', form) as string | undefined;
  const navigate = useNavigate();
  const { id } = useParams<{ id?: string }>();
  const isEdit = Boolean(id);
  const [params] = useSearchParams();
  // Only an Admin or Super Admin can assign work (the API enforces the same rule).
  const canAssign = isAdminRole(useAppSelector((s) => s.auth.user?.role));
  // A partner raising a work item is the referrer, so only staff are asked who referred it.
  const isReferral = Form.useWatch('isReferral', form) as boolean | undefined;
  const isPartnerUser = useAppSelector((s) => s.auth.user?.role) === 'Agent';
  // The saved record while editing, so values this form does not show are not lost.
  const [saved, setSaved] = useState<Ticket | null>(null);
  // A draft was never really created: resuming one to finish it should behave like a fresh create
  // (full validation, documents card shown), not like editing an existing work item.
  const isDraftTicket = isEdit && Boolean(saved?.isDraft);
  const formIsEdit = isEdit && !isDraftTicket;
  const watchedStatus = Form.useWatch('status', form) as string | undefined;
  // Changing the status of a saved work item needs a comment.
  const statusMoved = formIsEdit && Boolean(saved && watchedStatus && watchedStatus !== saved.status);
  // The global menu's "Credit Card" entry opens straight into the form, letting the Bill Payment / Swipe
  // choice happen there instead of as two separate menu entries.
  const types = isPartnerUser ? WORK_ITEM_TYPES.filter((t) => PARTNER_TYPES.includes(t.value)) : WORK_ITEM_TYPES;
  const rawType = params.get('type');
  const isCreditCardPick = !isEdit && rawType === 'CreditCard';
  const requested = isCreditCardPick ? 'CCBillPayment' : (types.find((t) => t.value === rawType)?.value ?? 'Insurance');
  const [ticketType, setTicketType] = useState<TicketType>(requested);
  // The Endorsement and Claim buttons on an insurance work item open the Support form with that chosen and its vehicle filled in.
  const about = ['Endorsement', 'Claim'].find((v) => v === params.get('about'));
  const from = useLocation().state as { vehicleRegNo?: string; linkedTicketId?: string } | null;
  const isInsurance = ticketType === 'Insurance';
  // Resolved: whose policy it is, for which vehicle and until when, can no longer be changed here (the server refuses it too).
  const settled = formIsEdit && isInsurance && saved?.status === 'Resolved';
  // For new General and Support work, anyone creating it chooses who will do it (the API allows the same).
  const showAssign = canAssign || (!formIsEdit && (ticketType === 'General' || ticketType === 'Support'));
  // Loans ask for the customer inside their own application page.
  // Only new work items (or a draft being finished): older real records may lack these details and must stay editable.
  const newRequired = formIsEdit ? [] : [{ required: true, message: 'Required' }];
  // Insurance work items must carry their settings and an internal note from the start.
  const insuranceRequired = isInsurance ? newRequired : [];
  const hasCustomer = isInsurance || isCreditCard(ticketType);

  // Choosing another kind from the menu while already on this page starts a fresh form.
  useEffect(() => {
    if (isEdit) return;
    form.resetFields();
    form.setFieldsValue({ ticketType: requested, priority: defaultPriority(requested) });
    if (requested === 'Insurance' && from?.vehicleRegNo) form.setFieldsValue({ vehicleRegNo: from.vehicleRegNo });
    if (requested === 'Support' && about) form.setFieldsValue({ supportIssueCategory: about, vehicleRegNo: from?.vehicleRegNo, linkedTicketId: from?.linkedTicketId });
    setTicketType(requested);
  }, [requested, about, from?.vehicleRegNo, from?.linkedTicketId, isEdit, form]);

  // What an earlier work item of this vehicle filled in, so another number takes it out again. Nothing typed is ever replaced.
  const filled = useRef<Record<string, unknown>>({});
  const lookup = useRef(0);
  const fillFrom = async (hit: VehicleTicket | null) => {
    const mine = ++lookup.current;
    const stale = Object.keys(filled.current).filter((k) => form.getFieldValue(k) === filled.current[k]);
    filled.current = {};
    if (stale.length) form.setFieldsValue(Object.fromEntries(stale.map((k) => [k, FORM_DEFAULTS[k]])));
    if (!hit || hit.recent || !hit.ticketId || !hit.canOpen) return;
    try {
      const previous = await api.getTicketById(hit.ticketId);
      if (!previous || lookup.current !== mine) return;
      const values = Object.fromEntries(Object.entries(fromPreviousTicket(previous)).filter(([k]) => {
        const now = form.getFieldValue(k);
        return isBlank(now) || (now === FORM_DEFAULTS[k] && !form.isFieldTouched(k));
      }));
      filled.current = values;
      form.setFieldsValue(values);
    } catch {
      if (lookup.current === mine) message.error('The earlier details could not be loaded. Enter them yourself.');
    }
  };

  const [loadingTicket, setLoadingTicket] = useState(isEdit);
  /** Sends what was saved when this form was opened as well, so another person's changes since are not wiped. */
  const saveTicket = (ticketId: string, data: Partial<Ticket>) => {
    if (!formIsEdit || !saved) return api.updateTicket(ticketId, data);
    const { payment: _payment, ...details } = data;
    const was = Object.fromEntries(Object.keys(details).filter((k) => k !== 'note' && k !== 'isDraft').map((k) => [k, (saved as unknown as Record<string, unknown>)[k] ?? null]));
    return saveOver((overwrite) => api.updateTicket(ticketId, { ...data, was, ...(overwrite ? { overwrite } : {}) }));
  };
  const { mutate: create, loading: creating, error: createError } = useMutation(api.createTicket);
  const { mutate: update, loading: updating, error: updateError } = useMutation(saveTicket);
  const saving = creating || updating;
  // A refused save (for example a vehicle that already has an insurance work item) says why, instead of doing nothing.
  useEffect(() => { if (createError) message.error(createError, 8); }, [createError]);
  useEffect(() => { if (updateError) message.error(updateError, 8); }, [updateError]);

  /* ── Load existing ticket when editing ─────────────────────────────── */
  useEffect(() => {
    if (!isEdit || !id) return;
    (async () => {
      try {
        const t = await api.getTicketById(id);
        if (!t) { message.error('Work item not found'); navigate('/tickets'); return; }
        if (t.canEdit === false) { navigate(`/tickets/${id}`, { replace: true }); return; }
        setSaved(t);

        // A draft holds its raw, maybe-incomplete form as-is; nothing to derive from policy/customer fields yet.
        if (t.isDraft) {
          setTicketType((t.draftFormData?.ticketType as TicketType) ?? t.ticketType);
          form.setFieldsValue(deserializeDraftValues(t.draftFormData ?? {}));
          setLoadingTicket(false);
          return;
        }

        setTicketType(t.ticketType);
        const [makePart, ...modelParts] = (t.vehicleName ?? '').split(' ');
        const baseValues: Record<string, any> = {
          lastInsuranceAmount: t.policy?.lastInsuranceAmount,
          dummyValues:     t.policy?.dummyValues === true ? 'Yes' : t.policy?.dummyValues === false ? 'No' : undefined,
          vehicleRegNo:    t.vehicleRegNo,
          linkedTicketId:  t.linkedTicketId ?? undefined,
          make:            makePart ?? '',
          model:           modelParts.join(' '),
          ownerName:       t.customerName,
          mobile:          t.customerMobile,
          ticketType:      t.ticketType,
          priority:        t.priority,
          status:          t.status,
          assignedToId:    t.assignedToId ?? undefined,
          isReferral:      !!t.referredById,
          referredById:    t.referredById ?? undefined,
          dueDate:         t.dueDate ? dayjs(t.dueDate) : undefined,
          notes:           t.internalNotes,
        };

        const insuranceValues = {
          insurer: t.policy.insurer,
          policyType: t.policy.policyType,
          policyNumber: t.policy.policyNumber,
          idv: t.policy.idv,
          netPremium: t.policy.netPremium,
          ncb: t.policy.ncbPercent,
          startDate: t.policy.startDate ? dayjs(t.policy.startDate) : undefined,
          expiryDate: t.policy.expiryDate ? dayjs(t.policy.expiryDate) : undefined,
          insuranceStatus: t.policy.insuranceStatus,
          paymentStatus: t.payment.paymentStatus,
        };

        const o2TaxiValues = t.o2TaxiTicketData ? {
          taxiQueryType: t.o2TaxiTicketData.queryType,
          taxiIssueSummary: t.o2TaxiTicketData.issueSummary,
          taxiReporterName: t.o2TaxiTicketData.riderOrDriverName,
          taxiReporterContact: t.o2TaxiTicketData.contactNumber,
          taxiTripId: t.o2TaxiTicketData.tripId,
          taxiSeverity: t.o2TaxiTicketData.severity,
          taxiExpectedResolution: t.o2TaxiTicketData.expectedResolutionDate ? dayjs(t.o2TaxiTicketData.expectedResolutionDate) : undefined,
          taxiRemarks: t.o2TaxiTicketData.remarks,
        } : {};

        const dailyValues = t.dailyActivityTicketData ? {
          dailyEmployeeName: t.dailyActivityTicketData.employeeName,
          dailyActivityDate: t.dailyActivityTicketData.activityDate ? dayjs(t.dailyActivityTicketData.activityDate) : undefined,
          dailyTaskTitle: t.dailyActivityTicketData.taskTitle,
          dailyTaskDescription: t.dailyActivityTicketData.taskDescription,
          dailyExpectedCompletion: t.dailyActivityTicketData.expectedCompletion ? dayjs(t.dailyActivityTicketData.expectedCompletion) : undefined,
          dailyActualCompletion: t.dailyActivityTicketData.actualCompletion ? dayjs(t.dailyActivityTicketData.actualCompletion) : undefined,
          dailyWorkStatus: t.dailyActivityTicketData.workStatus,
          dailyBlockers: t.dailyActivityTicketData.blockers,
          dailyManagerNotes: t.dailyActivityTicketData.managerNotes,
        } : {};

        const supportValues = t.supportTicketData ? {
          supportChannel: t.supportTicketData.channel,
          supportIssueCategory: t.supportTicketData.issueCategory,
          supportIssueSummary: t.supportTicketData.issueSummary,
          supportReporterName: t.supportTicketData.reporterName,
          supportReporterContact: t.supportTicketData.reporterContact,
          supportSeverity: t.supportTicketData.severity,
          supportRootCause: t.supportTicketData.rootCause,
          supportResolutionNotes: t.supportTicketData.resolutionNotes,
          supportResolvedAt: t.supportTicketData.resolvedAt ? dayjs(t.supportTicketData.resolvedAt) : undefined,
        } : {};

        const generalValues = t.generalTicketData ? {
          generalRequestCategory: t.generalTicketData.requestCategory,
          generalRequestTitle: t.generalTicketData.requestTitle,
          generalRequestDescription: t.generalTicketData.requestDescription,
          generalRequestedBy: t.generalTicketData.requestedBy,
          generalAssignedTeam: t.generalTicketData.assignedTeam,
          generalTargetDate: t.generalTicketData.targetDate ? dayjs(t.generalTicketData.targetDate) : undefined,
          generalBudgetAmount: t.generalTicketData.budgetAmount,
          generalRemarks: t.generalTicketData.remarks,
        } : {};

        const cc = t.creditCardTicketData;
        const cardValues = cc ? {
          ccBank: cc.bank,
          ccLast4: cc.cardLast4,
          ccAmount: cc.amount,
          ccChargePercent: cc.chargePercent,
          ccBillDueDate: cc.billDueDate ? dayjs(cc.billDueDate) : undefined,
          ccSwipeMachine: cc.swipeMachine,
          ccSwipeMode: cc.swipeMode,
        } : {};

        const loanValues = t.ticketType === 'Loans' ? fromLoan(t) : {};

        form.setFieldsValue({
          ...loanValues,
          ...baseValues,
          ...(t.insuranceDetails ? fromInsuranceDetails(t.insuranceDetails) : {}),
          ...insuranceValues,
          ...o2TaxiValues,
          ...dailyValues,
          ...supportValues,
          ...generalValues,
          ...cardValues,
        });
      } catch {
        message.error('Failed to load work item');
      } finally {
        setLoadingTicket(false);
      }
    })();
  }, [id, isEdit, form, navigate]);

  const [uploading, setUploading] = useState(false);
  // True from the moment Create/Save is pressed until the page moves on (or it fails), so there is no gap in which the
  // form can be touched or sent twice: the request, the file uploads and the hand-over to the next page are all covered.
  const [submitting, setSubmitting] = useState(false);
  const [draftSaving, setDraftSaving] = useState(false);
  const leaving = useRef(false);
  const loading = saving || uploading || submitting || draftSaving;
  const goTo = (path: string) => { leaving.current = true; navigate(path); };

  /** Files can only be attached once the work item exists. Returns how many failed. */
  const uploadFiles = async (ticketId: string, vals: Record<string, any>) => {
    const fields: [string, WorkItemFileKind][] = [['docInsurance', 'Insurance'], ['docRC', 'RC'], ['docAadhaar', 'Aadhaar'], ['docPAN', 'PAN'], ['docPhotos', 'VehiclePhoto'],
      ['docSalarySlips', 'SalarySlip'], ['docBank', 'BankStatement'], ['docITR', 'ITR'], ['docIncome', 'IncomeProof'], ['docCardImage', 'CardImage'], ['docOther', 'Other']];
    let failed = 0;
    setUploading(true);
    for (const [field, kind] of fields) {
      for (const f of vals[field] ?? []) {
        try { await uploadWorkItemFile(ticketId, f.originFileObj as File, kind); } catch { failed += 1; }
      }
    }
    setUploading(false);
    return failed;
  };

  const onFinish = async (vals: Record<string, unknown>) => {
    if (loading) return;
    setSubmitting(true);
    leaving.current = false;
    try { await submit(vals); } finally { if (!leaving.current) setSubmitting(false); }
  };

  const submit = async (vals: Record<string, unknown>) => {
    const selectedType = (vals.ticketType as TicketType) ?? ticketType;
    const today = dayjs();
    const defaultStart = today.format('YYYY-MM-DD');
    const defaultExpiry = today.add(365, 'day').format('YYYY-MM-DD');

    // The net premium typed in already includes 18% GST: it is what the customer pays. GST is only the part inside it.
    const netPremium = (vals.netPremium as number) ?? 0;
    const basePayload: Partial<Ticket> = {
      title: `${vals.vehicleRegNo ?? 'New'} — ${selectedType}`,
      priority: vals.priority as Ticket['priority'],
      ticketType: selectedType,
      status:   vals.status   as Ticket['status'],
      vehicleRegNo:   vals.vehicleRegNo as string ?? '',
      vehicleName:    `${vals.make ?? ''} ${vals.model ?? ''}`.trim(),
      customerName:   vals.ownerName as string ?? '',
      customerMobile: vals.mobile    as string ?? '',
      internalNotes:  vals.notes     as string,
      policy: {
        id: '',
        insurer: selectedType === 'Insurance' ? (vals.insurer as string ?? '') : 'Internal',
        policyType: (vals.policyType as Ticket['policy']['policyType']) ?? 'Comprehensive',
        policyNumber: vals.policyNumber as string,
        idv: vals.idv as number,
        netPremium,
        gst: Math.round(netPremium - netPremium / 1.18),
        totalPremium: Math.round(netPremium),
        ncbPercent: vals.ncb as number ?? 0,
        lastInsuranceAmount: (vals.lastInsuranceAmount as number | null) ?? undefined,
        dummyValues: vals.dummyValues === 'Yes' ? true : vals.dummyValues === 'No' ? false : undefined,
        startDate: (vals.startDate as Dayjs)?.format('YYYY-MM-DD') ?? defaultStart,
        expiryDate: (vals.expiryDate as Dayjs)?.format('YYYY-MM-DD') ?? defaultExpiry,
        insuranceStatus: (vals.insuranceStatus as Ticket['policy']['insuranceStatus']) ?? 'Active',
      },
      payment: {
        amount: Math.round(netPremium),
        paymentStatus: 'Pending',
      },
    };

    if (selectedType === 'Insurance') {
      basePayload.title = `${vals.vehicleRegNo ?? 'Vehicle'} ${vals.vehicleType ?? ''} Insurance`.replace(/\s+/g, ' ');
    }

    if (selectedType === 'O2Taxi') {
      const o2TaxiData: O2TaxiTicketData = {
        appName: 'O2 Taxi',
        queryType: vals.taxiQueryType as O2TaxiTicketData['queryType'],
        issueSummary: vals.taxiIssueSummary as string,
        riderOrDriverName: vals.taxiReporterName as string,
        contactNumber: vals.taxiReporterContact as string,
        tripId: vals.taxiTripId as string,
        severity: vals.taxiSeverity as O2TaxiTicketData['severity'],
        expectedResolutionDate: (vals.taxiExpectedResolution as Dayjs)?.format('YYYY-MM-DD'),
        remarks: vals.taxiRemarks as string,
      };
      basePayload.o2TaxiTicketData = o2TaxiData;
      basePayload.title = `O2 Taxi - ${vals.taxiIssueSummary ?? 'Query'}`;
    }

    if (selectedType === 'General' || selectedType === 'Payment') {
      // Starts from the saved record, so details this form no longer asks for are not lost on edit.
      const generalData: GeneralTicketData = {
        ...saved?.generalTicketData,
        requestCategory: vals.generalRequestCategory as GeneralTicketData['requestCategory'],
        requestTitle: vals.generalRequestTitle as string,
        requestDescription: vals.generalRequestDescription as string,
        requestedBy: vals.generalRequestedBy as string,
        budgetAmount: vals.generalBudgetAmount as number,
      };
      basePayload.generalTicketData = generalData;
      basePayload.title = (vals.generalRequestTitle as string) || 'General Task';
    }

    if (selectedType === 'DailyActivity' || selectedType === 'Office') {
      const dailyData: DailyActivityTicketData = {
        ...saved?.dailyActivityTicketData,
        activityDate: (vals.dailyActivityDate as Dayjs)?.format('YYYY-MM-DD'),
        taskTitle: vals.dailyTaskTitle as string,
        taskDescription: vals.dailyTaskDescription as string,
        // Asked only while editing.
        ...(formIsEdit ? { blockers: vals.dailyBlockers as string } : {}),
      };
      basePayload.dailyActivityTicketData = dailyData;
      basePayload.title = (vals.dailyTaskTitle as string) || 'Daily Activity';
    }

    if (selectedType === 'Support' || selectedType === 'Other') {
      const supportData: SupportTicketData = {
        ...saved?.supportTicketData,
        channel: vals.supportChannel as SupportTicketData['channel'],
        issueCategory: vals.supportIssueCategory as SupportTicketData['issueCategory'],
        issueSummary: vals.supportIssueSummary as string,
        reporterName: vals.supportReporterName as string,
        reporterContact: vals.supportReporterContact as string,
        ...(formIsEdit ? { rootCause: vals.supportRootCause as string, resolutionNotes: vals.supportResolutionNotes as string } : {}),
      };
      basePayload.supportTicketData = supportData;
      const category = supportData.issueCategory;
      basePayload.title = category === 'Endorsement' || category === 'Claim'
        ? `${category} - ${String(vals.vehicleRegNo ?? '').toUpperCase()} - ${vals.supportIssueSummary}`
        : `Support - ${vals.supportIssueSummary ?? 'Issue'}`;
    }

    if (selectedType === 'Loans') {
      const application = toLoanDetails(vals as Record<string, any>);
      if (application) basePayload.loanDetails = application;
      basePayload.title = `${vals.loanType} Loan - ${vals.ownerName}`;
    }

    if (isCreditCard(selectedType)) {
      const swipe = selectedType === 'CCSwipe';
      basePayload.creditCardTicketData = {
        bank: vals.ccBank as string,
        cardLast4: vals.ccLast4 as string,
        amount: vals.ccAmount as number,
        chargePercent: vals.ccChargePercent as number,
        ...(swipe
          ? { swipeMachine: (vals.ccSwipeMachine as string) || undefined, swipeMode: vals.ccSwipeMode as string }
          : { billDueDate: (vals.ccBillDueDate as Dayjs)?.format('YYYY-MM-DD') }),
      };
      basePayload.title = `${typeLabel(selectedType)} - ${vals.ownerName}`;
    }

    // Only insurance work has a policy and a vehicle; General, Support and Daily Activity have no customer.
    if (selectedType !== 'Insurance') {
      delete basePayload.policy;
      delete basePayload.payment;
      // Support work names a vehicle so the server can link it to that vehicle's insurance work item.
      if (selectedType === 'Support') basePayload.linkedTicketId = (vals.linkedTicketId as string | undefined) ?? null;
      else delete basePayload.vehicleRegNo;
      delete basePayload.vehicleName;
      if (selectedType !== 'Loans' && !isCreditCard(selectedType)) {
        delete basePayload.customerName;
        delete basePayload.customerMobile;
      }
      // For credit card work the payment tracked is the charge collected from the customer.
      const amount = isCreditCard(selectedType)
        ? Math.round((vals.ccAmount as number) * (vals.ccChargePercent as number)) / 100
        : (vals.generalBudgetAmount as number) ?? 0;
      const paymentStatus = isCreditCard(selectedType) ? ((vals.ccPaymentStatus as Ticket['payment']['paymentStatus']) ?? 'Pending') : 'Pending';
      // General and Daily Activity work is never paid for, so it gets no payment tracking at all.
      if (!formIsEdit && selectedType !== 'General' && selectedType !== 'DailyActivity') basePayload.payment = { amount, paymentStatus };
    }

    if (canAssign || (!formIsEdit && (selectedType === 'General' || selectedType === 'Support'))) {
      const assignee = (vals.assignedToId as string | undefined) ?? null;
      if (formIsEdit || assignee) basePayload.assignedToId = assignee as string;
    }

    if (!isPartnerUser) basePayload.referredById = vals.isReferral ? ((vals.referredById as string | undefined) ?? null) : null;

    if (selectedType === 'Insurance') {
      const details = toInsuranceDetails(vals as Record<string, any>);
      if (details) basePayload.insuranceDetails = details;
      // Keep policy values this form has no field for (for example the renewal date).
      if (saved?.policy) basePayload.policy = { ...saved.policy, ...basePayload.policy! };
    }

    // Editing a real work item must never reset what has been recorded as paid; finalizing a draft is really
    // a create, so the payment just computed above is kept.
    // Until it is paid, the amount still follows the premium, so a corrected premium corrects what is asked for.
    if (formIsEdit) {
      if (saved?.payment && saved.payment.paymentStatus === 'Pending' && selectedType === 'Insurance') {
        // Only the amount: what was received meanwhile must not be put back to what this form was opened with.
        basePayload.payment = { amount: Math.round(netPremium) } as Ticket['payment'];
      } else delete basePayload.payment;
    }
    if (isDraftTicket) basePayload.isDraft = false;
    if (statusMoved) (basePayload as { note?: string }).note = (vals.statusNote as string).trim();

    if (isEdit && id) {
      const t = await update(id, basePayload);
      if (!t) return;
      if (isDraftTicket) {
        const failed = await uploadFiles(t.id, vals);
        if (failed) message.warning(`Work item created, but ${failed} file(s) did not upload. Add them from its Documents tab.`, 8);
        else message.success('Work item created successfully!');
      } else {
        message.success('Work item updated successfully!');
      }
      goTo(`/tickets/${id}`);
    } else {
      const t = await create(basePayload);
      if (!t) return;
      const failed = await uploadFiles(t.id, vals);
      if (failed) message.warning(`Work item created, but ${failed} file(s) did not upload. Add them from its Documents tab.`, 8);
      if (!failed) message.success('Work item created successfully!');
      goTo(`/tickets/${t.id}`);
    }
  };

  /** Keeps the form exactly as typed, invalid or incomplete, and saves it as a draft (no validation). */
  const saveDraft = async () => {
    if (loading) return;
    setDraftSaving(true);
    try {
      const vals = form.getFieldsValue(true) as Record<string, unknown>;
      const selectedType = (vals.ticketType as TicketType) ?? ticketType;
      const draftFormData = serializeDraftValues({ ...vals, ticketType: selectedType });
      if (isEdit && id) {
        const t = await update(id, { isDraft: true, ticketType: selectedType, draftFormData });
        if (t) message.success('Draft saved.');
      } else {
        // Moves to the draft's own edit URL, which is still this same form page: no unmount to rely on, so
        // the saving indicator is always cleared below instead of being left for a page that never changes.
        const t = await create({ isDraft: true, ticketType: selectedType, draftFormData });
        if (t) { message.success('Draft saved. Resume it anytime from Drafts.'); navigate(`/tickets/${t.id}/edit`); }
      }
    } finally {
      setDraftSaving(false);
    }
  };

  const discardCurrentDraft = async () => {
    if (!id) return;
    try {
      await api.discardDraft(id);
      message.success('Draft discarded.');
      goTo('/tickets/drafts');
    } catch {
      message.error('Failed to discard draft');
    }
  };

  const sendWhatsApp = async () => {
    if (ticketType !== 'Insurance') {
      message.info('WhatsApp template is available for Insurance work items only.');
      return;
    }

    try {
      const values = await form.validateFields([
        'vehicleRegNo',
        'ownerName',
        'mobile',
        'insurer',
        'policyType',
        'netPremium',
        'startDate',
        'expiryDate',
      ]);

      const phoneRaw = String(values.mobile || '');
      const digits = phoneRaw.replace(/\D/g, '');
      const phone = digits.length === 10 ? `91${digits}` : digits;
      if (!/^\d{12}$/.test(phone)) {
        message.error('Enter a valid 10-digit mobile number');
        return;
      }

      const msg = [
        'Hello,',
        'I would like to submit an insurance application with the following details:',
        `Registration No: ${values.vehicleRegNo ?? 'N/A'}`,
        `Owner Name: ${values.ownerName ?? 'N/A'}`,
        `Mobile: ${values.mobile ?? 'N/A'}`,
        `Insurer: ${values.insurer ?? 'N/A'}`,
        `Policy Type: ${values.policyType ?? 'N/A'}`,
        `Net Premium: ₹${Number(values.netPremium ?? 0).toLocaleString('en-IN')}`,
        `Start Date: ${(values.startDate as any)?.format ? (values.startDate as any).format('DD/MM/YYYY') : values.startDate}`,
        `Expiry Date: ${(values.expiryDate as any)?.format ? (values.expiryDate as any).format('DD/MM/YYYY') : values.expiryDate}`,
        '',
        'Please contact me with the next steps.',
      ].join('\n');

      const url = `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
      window.open(url, '_blank');
    } catch (err) {
      if (err && typeof err === 'object' && 'errorFields' in err) {
        message.error('Please complete the required fields before sending to WhatsApp.');
      }
    }
  };

  const pageStyle: React.CSSProperties = {
    minHeight: '100%',
    background: '#ffffff',
    padding: '8px 0 32px',
    fontFamily: 'var(--font-family)',
  };

  const card: React.CSSProperties = {
    background: '#fff',
    borderRadius: 18,
    boxShadow: '0 1px 2px rgba(15,23,42,.04), 0 12px 28px -20px rgba(15,23,42,.25)',
    border: '1px solid #e9edf3',
    padding: '18px clamp(16px, 3vw, 24px) 6px',
    marginBottom: 14,
  };

  const cardTitle: React.CSSProperties = {
    fontSize: 14.5,
    fontWeight: 800,
    color: '#0f172a',
    letterSpacing: '-0.01em',
    marginBottom: 11,
    paddingBottom: 10,
    borderBottom: '1px dashed #e2e8f0',
    display: 'flex',
    alignItems: 'center',
    gap: 10,
  };

  // A section heading with a tone-coloured icon badge; the surrounding card carries the matching
  // tone-* class, which both this badge and the card's top accent strip (.tf-card) pick up.
  const SectionTitle = ({ icon, children }: { icon: string; children: React.ReactNode }) => (
    <div style={cardTitle}><span className="workspace-module-icon">{icon}</span>{children}</div>
  );

  const lbl: React.CSSProperties = { fontSize: 14, fontWeight: 600, color: '#111827', marginBottom: 6, marginTop: 2, display: 'block' };
  const inp: React.CSSProperties = {
    padding: '10px 14px', borderRadius: 12, border: '1px solid #dfe5ee',
    background: '#fbfcfe', fontSize: 14, color: '#0f172a', width: '100%',
    boxSizing: 'border-box', outline: 'none',
  };
  const fw = { width: '100%' };
  const fl: React.CSSProperties = { fontSize: 13, color: '#111827' };

  const primaryBtn: React.CSSProperties = {
    padding: '9px 28px',
    borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: 'pointer',
  };
  const ghostBtn: React.CSSProperties = {
    padding: '8px 20px',
    borderRadius: 8, fontSize: 15, fontWeight: 500, cursor: 'pointer',
  };

  return (
    <div className="m-has-actionbar" style={pageStyle}>
      {/* While a work item is being created or saved the whole screen is covered, so nothing behind it can be touched. */}
      <Spin spinning={loading} fullscreen tip={draftSaving ? 'Saving draft…' : formIsEdit ? 'Saving work item…' : 'Creating work item…'} size="large" />
      {loadingTicket ? (
        <div style={{ display:'flex', justifyContent:'center', alignItems:'center', minHeight:300 }}>
          <Spin size="large" tip="Loading work item…" />
        </div>
      ) : (
      <>
      {/* ── Header bar ───────────────────────────────────────────────── */}
      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        marginBottom: 22,
        background: '#fff', borderRadius: 20, padding: '18px 22px',
        border: '1px solid #e9edf3', borderTop: '4px solid #4f46e5',
        boxShadow: '0 1px 2px rgba(15,23,42,.04), 0 12px 30px -20px rgba(15,23,42,.25)',
        flexWrap: 'wrap', gap: 12,
      }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <button className="action-button tf-ghost" style={ghostBtn} onClick={() => navigate(isDraftTicket ? '/tickets/drafts' : isEdit ? `/tickets/${id}` : '/tickets')}>← Back</button>
          <div>
            <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-0.02em', color: '#0f172a', margin: 0 }}>
              {isDraftTicket ? `Resume ${typeLabel(ticketType)} Draft` : isEdit ? `Edit ${typeLabel(ticketType)} Work Item` : `${(ticketType === 'Support' && about) || typeLabel(ticketType)} Work Item`}
            </div>
            <div style={{ fontSize: 15, color: '#111827', margin: 0 }}>
              {isDraftTicket ? 'Finish the details, or save your progress again' : isEdit ? 'Update the details' : `Fill in the ${((ticketType === 'Support' && about) || typeLabel(ticketType)).toLowerCase()} details`}
            </div>
          </div>
        </div>
        <div className="m-actionbar" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {!isEdit && <button className="action-button tf-ghost" style={ghostBtn} onClick={() => form.resetFields()}>Clear form</button>}
          {isDraftTicket && (
            <button className="action-button tf-ghost" style={ghostBtn} disabled={loading} onClick={discardCurrentDraft}>Discard draft</button>
          )}
          {!formIsEdit && (
            <button className="action-button tf-ghost" style={{ ...ghostBtn, opacity: loading ? 0.8 : 1 }} disabled={loading} onClick={saveDraft}>
              {draftSaving ? <Spin size="small" /> : 'Save as Draft'}
            </button>
          )}
          <button
            className="action-button tf-primary"
            style={{ ...primaryBtn, opacity: loading ? 0.8 : 1 }}
            onClick={() => form.submit()}
            disabled={loading}
          >
            {loading ? <Spin size="small" /> : formIsEdit ? 'Save Changes' : 'Create Work Item'}
          </button>
        </div>
      </div>

      <Form form={form} layout="vertical" onFinish={onFinish} className="tf-form"
        initialValues={{ priority: defaultPriority(requested), status:'Open', ticketType: requested, ncb:0, insuranceStatus:'Active', paymentStatus:'Pending' }}>

        {settled && <Alert type="info" showIcon style={{ marginBottom: 12 }} message="Resolved: the vehicle number, customer name, chassis and engine numbers and the policy expiry are locked. Change the status to Reopened to correct them." />}
        <div className="tf-layout">

          {/* ── LEFT COLUMN ─────────────────────────────────────────── */}
          <div>

            {/* Picked "Credit Card" from the menu: choose which kind before anything else. */}
            {isCreditCardPick && (
            <div className="tf-card tone-amber" style={card}>
              <SectionTitle icon="💳">Credit Card Work Type</SectionTitle>
              <Form.Item name="ticketType" label="Choose one" rules={[{ required: true, message: 'Required' }]} style={{ marginBottom: 0 }}>
                <Select style={fw} onChange={(v: TicketType) => setTicketType(v)}
                  options={[{ value: 'CCBillPayment', label: 'Credit Card Bill Payment' }, { value: 'CCSwipe', label: 'Credit Card Swipe' }]} />
              </Form.Item>
            </div>
            )}

            {/* Vehicle details */}
            {isInsurance && (
            <div className="tf-card tone-blue" style={card}>
              <SectionTitle icon="🚗">Vehicle Details</SectionTitle>
              <div className="tf-fields tf-fields-3">
                <Form.Item name="vehicleRegNo" label="Registration No." rules={[{ required:true, message:'Required' }]}
                  style={{ marginBottom: 11 }}>
                  <Input disabled={settled && !!saved?.vehicleRegNo} autoFocus={!isEdit} placeholder="TN40AE6775" style={{ ...inp }} />
                </Form.Item>
                {!formIsEdit && <VehicleDuplicateCheck regNo={vehicleRegNo} onFound={fillFrom} />}
                <Form.Item name="vehicleType" label="Vehicle Type" rules={newRequired} style={{ marginBottom: 11 }}>
                  <Select style={fw} placeholder="Car, Bike, Auto or Commercial vehicle" options={VEHICLE_TYPES}
                    onChange={(vt: string) => {
                      // The usage, fuel and cover lists differ by vehicle type: drop a choice the new list does not have.
                      const stale = (name: string, ok: string[]) => { const cur = form.getFieldValue(name); if (cur && !ok.includes(cur)) form.setFieldValue(name, undefined); };
                      stale('vehicleUsage', usagesFor(vt).map((u) => u.value));
                      stale('fuelType', fuelsFor(vt));
                      stale('newCoverType', coversFor(vt).map((c) => c.value));
                    }} />
                </Form.Item>
                <Form.Item name="vehicleUsage" label="Usage" rules={newRequired} style={{ marginBottom: 11 }}>
                  <Select allowClear style={fw} placeholder="Select usage" options={usagesFor(vehicleType)} />
                </Form.Item>
                <Form.Item name="registrationDate" label="Registration Date" rules={newRequired} style={{ marginBottom: 11 }}>
                  <DatePicker style={fw} format="DD/MM/YYYY" />
                </Form.Item>
                <Form.Item name="manufactureMonth" label="Manufacturing Month" rules={newRequired} style={{ marginBottom: 11 }}>
                  <DatePicker style={fw} picker="month" format="MM/YYYY" />
                </Form.Item>
                <Form.Item name="make" label="Make" rules={[{ required:true, message:'Required' }]} style={{ marginBottom: 11 }}>
                  <Input placeholder="Mahindra" style={inp} />
                </Form.Item>
                <Form.Item name="model" label="Model" rules={[{ required:true, message:'Required' }]} style={{ marginBottom: 11 }}>
                  <Input placeholder="XUV3XO MX2 PRO" style={inp} />
                </Form.Item>
                <Form.Item name="variant" label="Variant" style={{ marginBottom: 11 }}>
                  <Input maxLength={80} placeholder="MX2 Pro AT (mStallion TCMPFi)" style={inp} />
                </Form.Item>
                <Form.Item name="fuelType" label="Fuel Type" rules={newRequired} style={{ marginBottom: 11 }}>
                  <Select placeholder="Select…" style={fw}>
                    {fuelsFor(vehicleType).map(f =>
                      <Select.Option key={f} value={f}>{f}</Select.Option>)}
                  </Select>
                </Form.Item>
                <Form.Item name="colour" label="Colour" rules={newRequired} style={{ marginBottom: 11 }}>
                  <Input placeholder="White" style={inp} />
                </Form.Item>
                <Form.Item name="chassisNo" label="Chassis No." rules={newRequired} style={{ marginBottom: 11 }}>
                  <Input disabled={settled && !!saved?.insuranceDetails?.chassisNumber} placeholder="MA1FT2…" style={inp} />
                </Form.Item>
                <Form.Item name="engineNo" label="Engine No." rules={newRequired} style={{ marginBottom: 11 }}>
                  <Input disabled={settled && !!saved?.insuranceDetails?.engineNumber} placeholder="G15B…" style={inp} />
                </Form.Item>
              </div>

            </div>
            )}

            {hasCustomer && (
            <div className="tf-card tone-green" style={card}>
              <SectionTitle icon="👤">Customer Details</SectionTitle>
              <div className={isInsurance ? 'tf-fields tf-fields-6' : 'tf-fields'}>
                <Form.Item name="ownerName" label={isInsurance ? 'Owner Name' : 'Customer Name'} rules={[{ required:true, message:'Required' }]} style={{ marginBottom: 11, gridColumn: isInsurance ? 'span 3' : undefined }}>
                  <Input disabled={settled && !!saved?.customerName} placeholder="Full name" style={inp} />
                </Form.Item>
                <Form.Item name="mobile" label="Mobile" rules={[{ required:true, message:'Required' }]} style={{ marginBottom: 11, gridColumn: isInsurance ? 'span 3' : undefined }}>
                  <Input placeholder="+91 98xxxxxxxx" style={inp} />
                </Form.Item>
                <Form.Item name="address" label="Address" style={{ marginBottom: 11, gridColumn: '1 / -1' }}>
                  <Input placeholder="Street, city, PIN" style={inp} />
                </Form.Item>
                {isInsurance && (
                <Form.Item name="ownerType" label="Owner Type" initialValue="Individual" style={{ marginBottom: 11, gridColumn: 'span 2' }}>
                  <Select style={fw} options={[{ value: 'Individual', label: 'Individual' }, { value: 'Corporate', label: 'Corporate' }]} />
                </Form.Item>
                )}
                {isInsurance && (<>
                <Form.Item name="city" label="City" style={{ marginBottom: 11, gridColumn: 'span 2' }}>
                  <Input maxLength={60} placeholder="Coimbatore" style={inp} />
                </Form.Item>
                <Form.Item name="pincode" label="Pincode" rules={[{ pattern: /^\d{6}$/, message: 'Enter a 6-digit pincode' }]} style={{ marginBottom: 11, gridColumn: 'span 2' }}>
                  <Input maxLength={6} inputMode="numeric" placeholder="641001" style={inp} />
                </Form.Item>
                </>)}
              </div>
            </div>
            )}

            {/* The kind is chosen before the form opens; it can still be changed while editing. */}
            <div className="tf-card tone-slate" style={{ ...card, display: isEdit ? undefined : 'none' }}>
              <SectionTitle icon="🗂️">Work Item Category</SectionTitle>
              <Form.Item name="ticketType" label="Work Item Type" rules={[{ required:true, message:'Required' }]} style={{ marginBottom: 11 }}>
                <Select style={fw} onChange={(v: TicketType) => setTicketType(v)}
                  options={[...types, ...(types.some((t) => t.value === ticketType) ? [] : [{ value: ticketType, label: typeLabel(ticketType) }])]} />
              </Form.Item>
            </div>

            {renderTicketTypeFields(ticketType, formIsEdit, settled)}
            {ticketType === 'Loans' && <LoanDetailsFields isEdit={formIsEdit} mandatory={!formIsEdit || !!saved?.loanDetails} />}

            {isInsurance && <InsuranceCoverFields isEdit={formIsEdit} mandatory={!formIsEdit} />}

          </div>{/* end left */}

          {/* ── RIGHT COLUMN ────────────────────────────────────────── */}
          <div>

            {/* Ticket settings */}
            <div className="tf-card tone-purple" style={card}>
              <SectionTitle icon="⚙️">Work Item Settings</SectionTitle>
              <Form.Item name="priority" label="Priority" rules={insuranceRequired} style={{ marginBottom: 11 }}>
                <Select style={fw}>
                  {['Critical','High','Medium','Low'].map(p =>
                    <Select.Option key={p} value={p}>{p}</Select.Option>)}
                </Select>
              </Form.Item>
              {showAssign && (
              <Form.Item name="assignedToId" label="Assign To" rules={canAssign ? insuranceRequired : []} style={{ marginBottom: 11 }}
                extra={canAssign ? undefined : 'Leave empty to keep it yourself.'}>
                <AssigneeSelect style={fw} />
              </Form.Item>
              )}
              {!isPartnerUser && (<>
              <Form.Item name="isReferral" valuePropName="checked" style={{ marginBottom: 8 }}>
                <Checkbox>Referral (came through an Askus Partner)</Checkbox>
              </Form.Item>
              {isReferral && (
              <Form.Item name="referredById" label="Askus Partner" style={{ marginBottom: 11 }}
                rules={[{ required: true, message: 'Select the partner who referred this customer.' }]}
                extra="Only partners already registered in the portal are listed.">
                <PartnerSelect style={fw} />
              </Form.Item>
              )}
              </>)}
              {/* Staff move a partner's work item along; it starts as Open. */}
              <Form.Item name="status" label="Initial Status" hidden={isPartnerUser} rules={insuranceRequired} style={{ marginBottom: 11 }}>
                <Select style={fw}>
                  {['Open','InProgress'].map(s =>
                    <Select.Option key={s} value={s}>{s === 'InProgress' ? 'In Progress' : s}</Select.Option>)}
                </Select>
              </Form.Item>
              {statusMoved && (
              <Form.Item name="statusNote" label="Status change comment" style={{ marginBottom: 11 }}
                rules={[{ required: true, whitespace: true, message: 'Add a comment for the status change.' }]}>
                <Input.TextArea rows={2} maxLength={2000} />
              </Form.Item>
              )}
              {!isEdit && !isPartnerUser && isCreditCard(ticketType) && (
              <Form.Item name="ccPaymentStatus" label="Charge Payment Status" initialValue="Pending" style={{ marginBottom: 11 }}>
                <Select style={fw} options={['Pending', 'Partial', 'Paid'].map((v) => ({ value: v, label: v }))} />
              </Form.Item>
              )}
              <Form.Item name="dueDate" label="Due Date" rules={insuranceRequired} style={{ marginBottom: 8 }}>
                <DatePicker style={fw} format="DD/MM/YYYY" />
              </Form.Item>
            </div>

            {/* Internal notes */}
            <div className="tf-card tone-teal" style={card}>
              <SectionTitle icon="📝">Internal Notes</SectionTitle>
              <Form.Item name="notes" style={{ marginBottom: 0 }}
                rules={isInsurance && !formIsEdit ? [{ required: true, whitespace: true, message: 'Add an internal note.' }] : []}>
                <Input.TextArea rows={4} placeholder="Notes for the team…"
                  style={{ resize: 'none', width: '100%', borderRadius: 7,
                    border: '1px solid #e0e0e0', fontSize: 14, padding: '8px 12px' }} />
              </Form.Item>
            </div>

            {/* Documents — every kind of work item can carry images, PDFs, Word or Excel files, not only Insurance/Loans. */}
            {!isEdit && !collectsDocumentsInline(ticketType) && (
            <div className="tf-card tone-pink" style={card}>
              <SectionTitle icon="📎">Documents (optional)</SectionTitle>
              <Form.Item name="docOther" valuePropName="fileList" getValueFromEvent={(e) => (Array.isArray(e) ? e : e?.fileList)} noStyle>
                <Upload multiple beforeUpload={() => false} accept=".pdf,.jpg,.jpeg,.png,.doc,.docx,.xls,.xlsx" listType="text">
                  <button type="button" className="action-button tf-ghost" style={ghostBtn}>
                    <UploadOutlined style={{ marginRight: 6 }} />Upload image, PDF, Word or Excel
                  </button>
                </Upload>
              </Form.Item>
              <div style={{ ...fl, marginTop: 8 }}>Images (JPG/PNG), PDFs, Word (DOC/DOCX) and Excel (XLS/XLSX), up to 10 MB each. Optional — more can be added later from its Documents tab.</div>
            </div>
            )}

            {/* Helper hint */}
            <div style={{
              background: '#eff6ff',
              borderRadius: 12, padding: '14px 16px',
              fontSize: 13, color: '#111827', lineHeight: 1.8,
              border: '1px solid #d0e2ff',
            }}>
              <div style={{ fontWeight: 700, color: '#1e40af', marginBottom: 4 }}>Required fields</div>
              Fields marked with * are required.
              <div style={{ marginTop: 8, color: '#111827' }}>
                {isEdit ? 'Documents can be added or removed from its Documents tab.' : 'Any documents above upload once the work item is saved.'}
              </div>
            </div>

          </div>{/* end right */}
        </div>
      </Form>
      </>
      )}
    </div>
  );
}
