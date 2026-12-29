import { fetch as expoFetch } from 'expo/fetch';
import { File } from 'expo-file-system';
import { API_BASE_URL } from '@/lib/config';

export type JobPreferences = {
  salary_floor?: number;
  locations?: string[];
  excluded_roles?: string[];
  work_mode?: 'remote' | 'hybrid' | 'onsite';
  seniority?: 'entry' | 'mid' | 'senior' | 'lead' | 'executive';
};

export type JobPreferenceDraft = {
  salary?: string;
  locations?: string;
  excluded?: string;
  mode?: string;
  level?: string;
};

export function parseJobPreferenceDraft(draft: JobPreferenceDraft): JobPreferences {
  const prefs: JobPreferences = {};
  const salary = draft.salary?.trim();
  if (salary) {
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(salary)) throw Error('Use whole dollars, for example 120000.');
    prefs.salary_floor = Number(salary.replaceAll(',', ''));
    if (prefs.salary_floor < 1 || prefs.salary_floor > 9999999) throw Error('Enter a salary between 1 and 9,999,999.');
  }
  const list = (value = '') => {
    const lines = value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (lines.length > 5 || lines.some(line => line.length > 80)) throw Error('Use up to five lines of 80 characters each.');
    return lines;
  };
  const locations = list(draft.locations);
  const excluded = list(draft.excluded);
  if (locations.length) prefs.locations = locations;
  if (excluded.length) prefs.excluded_roles = excluded;
  if (draft.mode) prefs.work_mode = draft.mode as JobPreferences['work_mode'];
  if (draft.level) prefs.seniority = draft.level as JobPreferences['seniority'];
  return prefs;
}

export type Profile = {
  profile_id: string;
  cv_markdown: string;
  target_roles: string[] | null;
  preferences: (Record<string, unknown> & { job_search?: JobPreferences }) | null;
  updated_at?: string;
};

/** Extra facts added after the CV: scope, a result and tools per role, plus other work. */
export type ProfileDetails = {
  roles: { label: string; scope: string; result: string; tools: string }[];
  extras: string;
};

export type WorkRightsStatus = 'citizen_pr' | 'visa_491' | 'visa_494' | 'needs_sponsorship' | 'other';
export type WorkRights = { status: WorkRightsStatus; note: string; country?: string };
export type WorkRightsVerdict = 'eligible' | 'check' | 'not_eligible' | 'unknown';
export type WorkRightsResult = { verdict: WorkRightsVerdict; summary: string; evidence: string };

export type FeedbackKind = 'bug' | 'idea' | 'other';

// How a cover letter sounds. Professional is the default voice.
export type LetterTone = 'professional' | 'warm' | 'direct';
export const LETTER_TONES: { key: LetterTone; label: string; hint: string }[] = [
  { key: 'professional', label: 'Professional', hint: 'Polished and measured.' },
  { key: 'warm', label: 'Warm', hint: 'Friendlier, like a colleague.' },
  { key: 'direct', label: 'Direct', hint: 'Short and to the point.' },
];

// The structured CV behind a generated PDF. Only the wording is editable:
// jobs, employers, dates and the rest stay as generated.
export type CvNotes = { strongest_matches?: string[]; unsupported_requirements?: string[]; questions?: string[];
  /** Words from the ad: in the CV, backed but not used, and not in the profile. */
  ad_terms?: AdTerms };
export type AdTerms = { used: string[]; unused: string[]; missing: string[] };
export type CvDraft = {content:CvContent; signature:string; expires:number};
export type CvContent = {
  notes?: CvNotes;
  contact_line?: string;
  name?: string;
  headline?: string;
  summary?: string;
  core_competencies?: string[];
  experience?: { company?: string; title?: string; location?: string; dates?: string; bullets: string[] }[];
  key_projects?: { name?: string; description: string; tools?: string }[];
  education?: { degree?: string; institution?: string; year?: string }[];
  certifications?: { name?: string; issuer?: string; year?: string }[];
  skill_groups?: { category?: string; items?: string[] }[];
  additional_information?: string[];
};
// The structured cover letter behind a generated PDF. Only the wording is
// editable; the name, contact line and credentials stay as generated.
export type LetterContent = {
  candidate_name?: string;
  greeting?: string;
  opening?: string;
  profile_intro?: string;
  achievements?: string[];
  contribution?: string;
  bridge?: string;
  closing?: string;
};
export type LetterEdits = {
  greeting: string;
  opening: string;
  profile_intro: string;
  achievements: string[];
  contribution: string;
  bridge: string;
  closing: string;
};
export type CvSuggestion =
  | { status: 'ready'; target: 'bullet' | 'summary'; job_index: number | null; line: string; note: string; warnings: string[] }
  | { status: 'needs_info'; question: string }
  | { status: 'unsupported'; note: string };
export type LetterSuggestion =
  | { status: 'ready'; target: 'achievement' | 'bridge'; line: string; note: string; warnings: string[] }
  | { status: 'needs_info'; question: string }
  | { status: 'unsupported'; note: string };
export type CvEdits = {
  summary: string;
  experience: { bullets: string[] }[];
  key_projects: { description: string }[];
};
/** A drafted answer to one application question (form question, screening question or selection criterion). */
export type ApplicationAnswer = {
  id: string;
  question: string;
  answer: string;
  note: string;
  /** The change requests made so far, oldest first. */
  changes: string[];
  word_count: number;
  created_at: string;
  updated_at: string;
  /** Sentences that claim more than the CV says; only on a fresh draft or revision. */
  warnings?: string[];
};

// Where the user is with a job. 'evaluated' = assessed, not applied yet.
export type ApplicationStatus = 'evaluated' | 'applied' | 'interviewing' | 'offer' | 'rejected' | 'withdrawn';

export type JobEvent = {
  kind: 'status' | 'follow_up';
  status: ApplicationStatus | null;
  note: string | null;
  created_at: string;
};

export type TrackingState = {
  status: ApplicationStatus;
  status_changed_at: string | null;
  last_follow_up_at: string | null;
  follow_up_due: boolean;
};

export type PrepAudience = 'recruiter_screen' | 'hiring_manager' | 'role_specific';

export type InterviewPrep = {
  overview: string;
  elevator_pitch: string;
  work_rights_answer: string;
  questions: {
    audience: PrepAudience;
    question: string;
    why_asked: string;
    answer: string;
    cv_evidence: string;
    fit: 'strong' | 'partial' | 'none';
  }[];
  gap_stories: { topic: string; suggestion: string }[];
  questions_to_ask: { audience: PrepAudience; question: string }[];
  checklist: string[];
  watch_outs: string[];
  created_at: string;
};

type InsightJobRef = { job_id: string; title: string | null; company: string | null };

export type CareerInsights = {
  summary: string;
  adjacent_titles: {
    title: string;
    axis: 'lateral' | 'stretch' | 'pivot';
    cv_evidence: string;
    why: string;
    gap_note: string;
    search_tip: string;
  }[];
  skill_gaps: {
    skill: string;
    kind: 'tooling' | 'domain' | 'soft' | 'credential';
    how_to_start: string;
    seen_in: number;
    jobs: InsightJobRef[];
  }[];
  strengths: { strength: string; cv_evidence: string; seen_in: number; jobs: InsightJobRef[] }[];
  jobs_considered: number;
  created_at: string;
};

/** Another saved entry that may be the same role. The user decides. */
export type DuplicateJob = {
  job_id: string;
  company: string | null;
  title: string | null;
  status: ApplicationStatus;
  source_url: string | null;
  content_url: string | null;
  score: number | null;
  reason: string;
};
export type DuplicateAnswer = 'same' | 'different';

export type ApplicationExample = { kind: 'direct' | 'related' | 'skip'; text: string; prompt: string; at: string };
export type JobSummary = {
  recommendation?: 'Apply' | 'Stretch' | 'Skip' | 'Check first' | 'In progress' | 'Closed';
  job_id: string;
  company: string | null;
  title: string | null;
  score: number | null;
  status: ApplicationStatus;
  status_changed_at?: string | null;
  follow_up_due?: boolean;
  work_rights_verdict?: WorkRightsVerdict | null;
  has_cv?: boolean;
  has_cover_letter?: boolean;
};

export type JobDetail = JobSummary & {
  raw_description?: string;
  profile_changed?: boolean;
  evaluation_id?: string;
  example?: ApplicationExample;
  question?: string;
  checks?: {
    fit?: {score:number;parts:{key:string;weight:number;rating:number;reason:string}[]};
    listing: string[]; company: string[]; deadlines: {text:string;source?:string}[]; risks: string[];
    expired: boolean; soon: boolean; previous?: number; change?: string; possibleDuplicate?: boolean;
    rows: {requirement:string; signal?:string; detail:string; kind:'strong'|'partial'|'missing'}[];
    // Added by the newer server. All absent on an older one.
    employer_checked?: boolean;
    duplicates?: DuplicateJob[];
    merged_jobs?: { job_id: string; source_url: string | null }[];
    merged_into?: string;
  } | null;
  report: Record<string, string>;
  last_follow_up_at?: string | null;
  events?: JobEvent[];
  interview_prep?: InterviewPrep | null;
  // Where the ad was actually read from, when not the link the user gave
  // (e.g. the employer's own copy of a Seek ad).
  content_url?: string | null;
  work_rights?: WorkRightsResult | null;
  [key: string]: unknown;
};

export type Session = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user_id: string;
  email: string;
  // When the access token expires (ms since epoch), worked out on this device
  // when the session arrives. Sessions saved before this existed lack it.
  expires_at?: number;
};

export function withExpiry(session: Session): Session {
  return { ...session, expires_at: Date.now() + session.expires_in * 1000 };
}

type RequestOptions = {
  method?: string;
  body?: unknown;
  token?: string | null;
  headers?: Record<string, string>;
  // Sign-in and refresh calls: never try to refresh around them.
  skipAuthRefresh?: boolean;
};

let tokenGetter: (() => string | null) | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setTokenGetter(getter: () => string | null) {
  tokenGetter = getter;
}

export function setUnauthorizedHandler(handler: () => void) {
  unauthorizedHandler = handler;
}

// Access tokens last an hour. The refresher (from AuthContext) swaps the
// refresh token for a new session and resolves to the new access token, or
// null when the session can't be renewed (then the user is signed out).
type SessionRefresher = () => Promise<string | null>;
let sessionRefresher: SessionRefresher | null = null;
let expiresAtGetter: (() => number | null) | null = null;
let refreshInFlight: { generation: number; promise: Promise<string | null> } | null = null;
const REFRESH_MARGIN_MS = 60_000;

// Which login the app is on. It moves on at every sign-in, sign-out and app
// restore, and stays put when a token is only renewed. A request remembers the
// generation it started in; if the generation has moved by the time an answer
// arrives, the answer belongs to someone who is no longer signed in, so it is
// dropped instead of being retried, shown or used to sign the next person out.
let loginGeneration = 0;

export function advanceLoginGeneration(): number {
  loginGeneration += 1;
  return loginGeneration;
}

export function currentLoginGeneration(): number {
  return loginGeneration;
}

/** Thrown when a signed-in request finishes after the login it belonged to has ended. */
export class StaleLoginError extends Error {
  constructor() {
    super('Your sign-in changed while this was running. Please try again.');
    this.name = 'StaleLoginError';
  }
}

export function isStaleLogin(error: unknown): error is StaleLoginError {
  return error instanceof StaleLoginError;
}

export function setSessionRefresher(refresher: SessionRefresher, getExpiresAt: () => number | null) {
  sessionRefresher = refresher;
  expiresAtGetter = getExpiresAt;
}

// Supabase refresh tokens are single-use: refreshing twice in parallel would
// spend the same token twice, which Supabase can treat as theft and revoke
// the whole session. So every caller in the same login shares one refresh at a
// time. A caller from a different login never joins another login's refresh.
function refreshSessionOnce(): Promise<string | null> {
  if (!sessionRefresher) return Promise.resolve(null);
  const generation = loginGeneration;
  if (refreshInFlight && refreshInFlight.generation === generation) return refreshInFlight.promise;
  const promise: Promise<string | null> = sessionRefresher().finally(() => {
    // Only clear our own entry: a newer login may have started its own refresh.
    if (refreshInFlight?.promise === promise) refreshInFlight = null;
  });
  refreshInFlight = { generation, promise };
  return promise;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;

  constructor(status: number, data: Record<string, unknown>) {
    super(
      typeof data.detail === 'string'
        ? data.detail
        : // The backend reports errors as { error }. Usage limits (429),
          // unreadable postings/files (422) and "AI busy, try again" (503
          // marked retryable) are worded for users; other statuses can be
          // developer-facing (Render's own 503 page included), so those stay
          // generic.
          (status === 429 || status === 422 || (status === 503 && data.retryable === true)) && typeof data.error === 'string'
          ? data.error
          : typeof data.message === 'string'
          ? data.message
          : 'Something went wrong. Please try again.',
    );
    this.status = status;
    this.data = data;
  }
}

async function request<T>(
  path: string,
  { method = 'GET', body, token, headers = {}, skipAuthRefresh = false }: RequestOptions = {},
): Promise<T> {
  const send = (authToken: string | null) =>
    fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body && !(body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...headers,
      },
      body:
        body && !(body instanceof FormData) ? JSON.stringify(body) : (body as BodyInit),
    });

  // The login this request belongs to is fixed together with the token it
  // sends. Sign-in and refresh calls carry no identity and are never stale.
  const generation = loginGeneration;
  let authToken = token ?? tokenGetter?.() ?? null;
  const bound = authToken !== null && !skipAuthRefresh;
  const ensureCurrent = () => {
    if (bound && generation !== loginGeneration) throw new StaleLoginError();
  };
  let response: Awaited<ReturnType<typeof send>>;
  let text: string;
  try {
    // Renew just before expiry rather than waiting for a 401.
    if (authToken && !token && !skipAuthRefresh) {
      const expiresAt = expiresAtGetter?.();
      if (expiresAt && expiresAt - Date.now() < REFRESH_MARGIN_MS) {
        authToken = (await refreshSessionOnce()) ?? authToken;
        ensureCurrent();
      }
    }
    response = await send(authToken);
    ensureCurrent();
    if (response.status === 401 && authToken && !skipAuthRefresh) {
      // Another request in this same login may already have renewed the session;
      // use that token rather than spending the refresh token again. A different
      // token from a different login is caught by ensureCurrent, never used here.
      const current = tokenGetter?.() ?? null;
      const fresh = current && current !== authToken ? current : await refreshSessionOnce();
      ensureCurrent();
      if (fresh) {
        response = await send(fresh);
        ensureCurrent();
      }
    }
    text = await response.text();
    ensureCurrent();
  } catch (error) {
    // A wait that fails (offline, timeout, a refresh that errors) after the
    // login has changed belongs to someone no longer signed in, so say so
    // distinctly rather than surfacing their network error. If the login is
    // still the same, the original error goes through untouched. This catch
    // deliberately stops before the unauthorized handler and the final
    // ApiError: signOut() moves the generation on, and a genuine 401 must
    // reach the caller as a 401, not as a stale error.
    if (isStaleLogin(error)) throw error;
    ensureCurrent();
    throw error;
  }
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      data = { message: text };
    }
  }
  if (response.status === 401 && !skipAuthRefresh) {
    unauthorizedHandler?.();
  }
  if (!response.ok) {
    throw new ApiError(response.status, data);
  }
  return data as T;
}

async function upload(path: string, field: string, uri: string, name: string, type?: string) {
  const form = new FormData();
  const file = new File(uri);
  form.append(field, file as unknown as Blob);
  // No Content-Type here on purpose: fetch sets multipart/form-data itself
  // with the boundary parameter the server's multipart parser needs to
  // split fields apart. Setting it manually (even to the same-looking
  // string) omits that boundary and the upload fails server-side.
  return request<{ profile_id: string; cv_markdown: string }>(path, {
    method: 'POST',
    body: form,
    headers: {
      ...(type ? { 'X-File-Type': type } : {}),
      ...(name ? { 'X-File-Name': name } : {}),
    },
  });
}

export const api = {
  sendMagicLink: (email: string) =>
    request<{ message: string }>('/auth/magic-link', {
      method: 'POST',
      body: { email },
      skipAuthRefresh: true,
    }),
  verify: (email: string, code: string) =>
    request<Session>('/auth/verify', {
      method: 'POST',
      body: { email, code },
      skipAuthRefresh: true,
    }),
  refreshSession: (refresh_token: string) =>
    request<Session>('/auth/refresh', {
      method: 'POST',
      body: { refresh_token },
      skipAuthRefresh: true,
    }),
  /** Recent roles read from the CV, newest first, to ask about each. */
  getProfileRoles: () => request<{ roles: string[] }>('/profile/roles'),
  saveProfileDetails: (details: ProfileDetails & {expected_details?: ProfileDetails|null;profile_id?:string}) =>
    request<{ details: ProfileDetails }>('/profile/details', { method: 'PUT', body: details }),
  getProfile: (token?: string | null) => request<Profile>('/profile', { token }),
  uploadProfile: (uri: string, name: string, type?: string) =>
    upload('/profile/upload', 'resume_file', uri, name, type),
  pasteProfile: (cv_markdown: string) =>
    request<{ profile_id: string; cv_markdown: string }>('/profile/paste', {
      method: 'POST',
      body: { cv_markdown },
    }),
  intakeProfile: (answers: Record<string, unknown>) =>
    request<{ profile_id: string; cv_markdown: string }>('/profile/intake', {
      method: 'POST',
      body: { answers },
    }),
  getPipeline: () =>
    request<{ jobs: JobSummary[] }>('/pipeline'),
  // hints: the job title and employer, typed by the user for links the server
  // can't read (Seek), so it can look for the employer's own copy instead.
  // employer_url (optional): the employer's own page, compared with the ad.
  evaluateUrl: (job_url: string, hints?: { job_title: string; job_company: string }, employer_url?: string) =>
    request<{ job_id: string; score: number; report: Record<string, string>; content_url?: string | null }>(
      '/evaluate',
      { method: 'POST', body: { job_url, ...hints, employer_url } },
    ),
  // The ad's text, read on the user's phone from a page they opened in the
  // in-app browser (app/read-ad.tsx), plus the link it came from. The server
  // evaluates the text and keeps the link as the job's source.
  evaluateCaptured: (job_description: string, job_url: string, employer_url?: string) =>
    request<{ job_id: string; score: number; report: Record<string, string> }>(
      '/evaluate',
      { method: 'POST', body: { job_description, job_url, employer_url } },
    ),
  evaluateText: (job_description: string, employer_url?: string) =>
    request<{ job_id: string; score: number; report: Record<string, string> }>(
      '/evaluate',
      { method: 'POST', body: { job_description, employer_url } },
    ),
  evaluateFile: (uri: string, name: string, type?: string, employer_url?: string) =>
    (async () => {
      const form = new FormData();
      const file = new File(uri);
      form.append('job_file', file as unknown as Blob);
      if (employer_url) form.append('employer_url', employer_url);
      return request<{ job_id: string; score: number; report: Record<string, string> }>(
        '/evaluate',
        {
          method: 'POST',
          body: form,
          headers: {
            ...(type ? { 'X-File-Type': type } : {}),
            ...(name ? { 'X-File-Name': name } : {}),
          },
        },
      );
    })(),
  saveExample: (id: string, evaluation_id: string, kind: ApplicationExample['kind'], text: string) =>
    request<{example: ApplicationExample}>(`/jobs/${encodeURIComponent(id)}/example`, { method: 'PUT', body: { evaluation_id, kind, text } }),
  getJob: (id: string) => request<JobDetail>(`/jobs/${encodeURIComponent(id)}`),
  /** The answer to "is this the same job as that one?". job_id is the entry to open. */
  resolveDuplicate: (id: string, other_job_id: string, answer: DuplicateAnswer) =>
    request<{ answer: DuplicateAnswer; job_id: string }>(`/jobs/${encodeURIComponent(id)}/duplicate`,
      { method: 'POST', body: { other_job_id, answer } }),
  setJobPreferences: (job_search: JobPreferences) =>
    request<{ job_search: JobPreferences }>('/profile/job-preferences', { method: 'PUT', body: { job_search } }),
  setTargetRoles: (roles: string[]) =>
    request<{ target_roles: string[] }>('/profile/target-roles', { method: 'PUT', body: { target_roles: roles } }),
  setWorkRights: (workRights: WorkRights) =>
    request<{ work_rights: WorkRights }>('/profile/work-rights', { method: 'PUT', body: workRights }),
  deleteAccount: () => request<{ deleted: boolean }>('/account', { method: 'DELETE' }),
  deleteJob: (id: string) =>
    request<{ deleted: boolean }>(`/jobs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getAnswers: (id: string) =>
    request<{ answers: ApplicationAnswer[] }>(`/jobs/${encodeURIComponent(id)}/answers`),
  draftAnswer: (id: string, question: string) =>
    request<{ answer: ApplicationAnswer }>(`/jobs/${encodeURIComponent(id)}/answers`, { method: 'POST', body: { question } }),
  reviseAnswer: (id: string, answerId: string, instruction: string) =>
    request<{ answer: ApplicationAnswer }>(`/jobs/${encodeURIComponent(id)}/answers/${encodeURIComponent(answerId)}/revise`, { method: 'POST', body: { instruction } }),
  deleteAnswer: (id: string, answerId: string) =>
    request<{ deleted: boolean }>(`/jobs/${encodeURIComponent(id)}/answers/${encodeURIComponent(answerId)}`, { method: 'DELETE' }),
  /** Works out only the visa verdict again for a job, from the work rights now saved. */
  recheckWorkRights: (id: string) =>
    request<{ work_rights: WorkRightsResult; score: number }>(`/jobs/${encodeURIComponent(id)}/work-rights-check`, { method: 'POST', body: {} }),
  setJobStatus: (id: string, status: ApplicationStatus) =>
    request<TrackingState & { job_id: string }>(`/jobs/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: { status } }),
  logFollowUp: (id: string) =>
    request<TrackingState & { job_id: string }>(`/jobs/${encodeURIComponent(id)}/follow-up`, { method: 'POST', body: {} }),
  draftFollowUp: (id: string) =>
    request<{ subject: string; body: string }>(`/jobs/${encodeURIComponent(id)}/follow-up/draft`, { method: 'POST', body: {} }),
  getInsights: () => request<{ insights: CareerInsights | null }>('/profile/insights'),
  buildInsights: () => request<{ insights: CareerInsights }>('/profile/insights', { method: 'POST', body: {} }),
  buildInterviewPrep: (id: string) =>
    request<{ job_id: string; interview_prep: InterviewPrep }>(`/jobs/${encodeURIComponent(id)}/interview-prep`, { method: 'POST', body: {} }),
  reviewCv: (id: string, draft: CvDraft, edits: CvEdits, allow_extra_page: boolean) =>
    request<{pdf_url:string;content:CvContent;warnings:string[]}>(`/jobs/${encodeURIComponent(id)}/cv/review`,
      {method:'PUT',body:{draft,edits,allow_extra_page}}),
  generateCv: (job_id: string) =>
    request<{
      pdf_url: string;
      tailored: boolean;
      page_count: number;
      ats_score: number;
      ats_grade: string;
      notes?: CvNotes | null;
      warnings: string[];
    }>('/cv/generate', { method: 'POST', body: { job_id, review_draft: true } }),
  generateCoverLetter: (job_id: string, tone?: LetterTone) =>
    request<{
      pdf_url: string;
      page_count: number;
      word_count: number;
      warnings: string[];
    }>('/cover-letter/generate', { method: 'POST', body: tone ? { job_id, tone } : { job_id } }),
  getCv: (id: string) =>
    request<{ content: CvContent; pdf_url: string }>(`/jobs/${encodeURIComponent(id)}/cv`),
  saveCv: (id: string, edits: CvEdits, allowExtraPage = false) =>
    request<{ pdf_url: string; page_count: number; content: CvContent; warnings: string[] }>(
      `/jobs/${encodeURIComponent(id)}/cv`,
      { method: 'PUT', body: allowExtraPage ? { ...edits, allow_extra_page: true } : edits }
    ),
  /** Proposes one honest CV line for a "what to change" item. Nothing is saved. */
  suggestCvLine: (id: string, suggestion: string) =>
    request<CvSuggestion>(`/jobs/${encodeURIComponent(id)}/cv/suggestion`, { method: 'POST', body: { suggestion } }),
  /** Proposes one honest cover letter line (an achievement or the bridge). Nothing is saved. */
  suggestLetterLine: (id: string, suggestion: string) =>
    request<LetterSuggestion>(`/jobs/${encodeURIComponent(id)}/cover-letter/suggestion`, { method: 'POST', body: { suggestion } }),
  getCoverLetter: (id: string) =>
    request<{ content: LetterContent; pdf_url: string }>(`/jobs/${encodeURIComponent(id)}/cover-letter`),
  saveCoverLetter: (id: string, edits: LetterEdits) =>
    request<{ pdf_url: string; page_count: number; content: LetterContent; warnings: string[] }>(
      `/jobs/${encodeURIComponent(id)}/cover-letter`,
      { method: 'PUT', body: edits }
    ),
  sendFeedback: (body: { message: string; kind: FeedbackKind; app_version?: string; platform?: string }) =>
    request<{ ok: boolean }>('/feedback', { method: 'POST', body }),
  // Works signed out: the work-rights verdict for a pasted ad, nothing saved.
  previewWorkRights: (job_text: string, work_rights: WorkRights) =>
    request<{ work_rights: WorkRightsResult }>('/preview/work-rights', { method: 'POST', body: { job_text, work_rights } }),
};

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

// Sites that block automated reading (mirrors the server's list in
// botWalls.mjs). For their links the app asks for the job title and employer
// so the server can find the employer's own copy instead.
const BLOCKED_JOB_SITES: { name: 'Seek' | 'Indeed'; hosts: string[] }[] = [
  { name: 'Seek', hosts: ['seek.com.au', 'seek.com', 'seek.co.nz'] },
  { name: 'Indeed', hosts: ['indeed.com'] },
];

export function blockedJobSite(raw: string): 'Seek' | 'Indeed' | null {
  try {
    const host = new URL(raw.trim()).hostname.toLowerCase();
    return BLOCKED_JOB_SITES.find((s) => s.hosts.some((d) => host === d || host.endsWith(`.${d}`)))?.name ?? null;
  } catch {
    return null;
  }
}

export function isSeekUrl(raw: string) {
  return blockedJobSite(raw) === 'Seek';
}

export function isFallbackToPaste(error: unknown) {
  return isApiError(error) && error.status === 422 && error.data.fallback === 'paste_text';
}

/** The server couldn't read the ad but a phone can (LinkedIn rate-limits our server): open it in app/read-ad.tsx. */
export function isReadOnPhone(error: unknown) {
  return isApiError(error) && error.status === 422 && error.data.read_on_phone === true;
}

/** The site's name for the in-app reader: Seek and Indeed always open there, LinkedIn when the server is refused. */
export function readerSiteName(raw: string): 'Seek' | 'Indeed' | 'LinkedIn' | null {
  const blocked = blockedJobSite(raw);
  if (blocked) return blocked;
  try {
    const host = new URL(raw.trim()).hostname.toLowerCase();
    return host === 'linkedin.com' || host.endsWith('.linkedin.com') ? 'LinkedIn' : null;
  } catch {
    return null;
  }
}

export function getDocumentUrl(detail: JobDetail, kind: 'cv' | 'cover') {
  // GET /jobs/:id returns exactly these two top-level keys — pdf_url for
  // the CV, cover_letter_url for the cover letter. No nesting, no
  // alternate names.
  const key = kind === 'cv' ? 'pdf_url' : 'cover_letter_url';
  const url = detail[key];
  return typeof url === 'string' ? url : null;
}

export async function openWithExpoFetch(url: string) {
  return expoFetch(url);
}