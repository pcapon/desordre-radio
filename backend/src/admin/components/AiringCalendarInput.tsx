import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import styled from 'styled-components';
import {
  Box,
  Button,
  DatePicker,
  Field,
  Flex,
  NumberInput,
  SingleSelect,
  SingleSelectOption,
  Tag,
  TextInput,
  TimePicker,
  Typography,
} from '@strapi/design-system';
import { ChevronLeft, ChevronRight, Cross, Image as ImageIcon } from '@strapi/icons';
import { getFetchClient, useStrapiApp } from '@strapi/strapi/admin';
import {
  addMonths,
  AIRING_TITLE_MAX,
  daysInMonth,
  describeRule,
  isoWeekday,
  LAST_WEEK,
  mergeDates,
  ruleDates,
  ruleMatches,
  toCalendar,
  validateRule,
  type Airing,
  type AiringImage,
  type AiringMedia,
  type Calendar,
  type Rule,
} from '../../azuracast/schedule';

type Props = {
  name: string;
  label?: ReactNode;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  value?: unknown;
  onChange: (name: string, value: unknown) => void;
};

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label, i) => ({ value: i + 1, label }));
const WEEKS = [
  { value: 1, label: '1st' },
  { value: 2, label: '2nd' },
  { value: 3, label: '3rd' },
  { value: 4, label: '4th' },
  { value: LAST_WEEK, label: 'Last' },
];
const MONTHS_SHOWN = 2;

// ---- local dates (the editor's calendar day; DatePicker works with Date) ----

const pad = (n: number) => String(n).padStart(2, '0');
const fromDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const firstOfMonth = (s: string) => `${s.slice(0, 7)}-01`;
const hhmm = (t: string | undefined) => (t ?? '').slice(0, 5);
const longDay = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
const shortDay = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthTitle = (month: string) =>
  new Date(`${month}T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The rule as stored: no monthly fields on a weekly rule, sorted lists. */
const cleanRule = (r: Rule): Rule => ({
  repeat: r.repeat,
  days: [...r.days].sort(),
  ...(r.repeat === 'monthly'
    ? { weeks: [...(r.weeks ?? [])].sort((a, b) => a - b), everyMonths: Math.max(1, r.everyMonths ?? 1) }
    : {}),
  startDate: r.startDate,
  endDate: r.endDate,
  startTime: r.startTime,
  endTime: r.endTime,
});
/** Same pattern and times, whatever the date range. */
const samePattern = (a: Rule, b: Rule) =>
  describeRule(a) === describeRule(b) && (a.repeat === 'weekly' || (a.everyMonths ?? 1) === (b.everyMonths ?? 1));

/**
 * `global::airing-calendar`: a show's air dates (see src/azuracast/schedule.ts).
 *
 * The top bar fills the calendar from a pattern ("1st & 3rd Tuesday, 18:00–20:00,
 * from … until …"); clicking a day adds or removes it, clicking its time edits
 * that one airing. Below, the list of every upcoming airing shows and takes its
 * audio (uploaded straight to AzuraCast, see src/azuracast/media.ts). Only the
 * dates go to AzuraCast; applied patterns are kept to show the show's regular
 * slot on the site.
 */
export default function AiringCalendarInput({ name, label, hint, error, required, disabled, value, onChange }: Props) {
  const today = fromDate(new Date());
  const calendar = useMemo(() => toCalendar(value), [value]);
  const byDate = useMemo(() => new Map(calendar.dates.map((a) => [a.date, a])), [calendar]);
  const upcoming = calendar.dates.filter((a) => a.date >= today);

  const [rule, setRule] = useState<Rule>({
    repeat: 'weekly',
    days: [],
    weeks: [1],
    everyMonths: 1,
    startDate: today,
    endDate: addMonths(today, 3),
    startTime: '20:00',
    endTime: '22:00',
  });
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [month, setMonth] = useState(firstOfMonth(today));
  const [active, setActive] = useState<string | null>(null);
  const [onlyMissing, setOnlyMissing] = useState(false);

  // Uploads finish asynchronously (several at once): they patch the latest
  // value, not the one of the render that started them.
  const latest = useRef(calendar);
  latest.current = calendar;
  const emit = (next: Calendar) => {
    latest.current = next;
    onChange(name, next);
  };
  const patch = (p: Partial<Rule>) => setRule((r) => ({ ...r, ...p }));

  const checkedRule = () => {
    const r = cleanRule(rule);
    const problems = validateRule(r);
    if (problems.length) {
      setMessage({ text: `Can't apply: ${problems.join(', ')}.`, error: true });
      return null;
    }
    return r;
  };

  const addPattern = () => {
    const r = checkedRule();
    if (!r) return;
    const added = ruleDates(r).filter((a) => a.date >= today);
    const rules = [...calendar.rules.filter((x) => !samePattern(x, r)), r];
    emit({ dates: mergeDates(calendar.dates, added), rules });
    setMessage({ text: `${added.length} date${added.length === 1 ? '' : 's'} added. Save the show to apply.` });
    setMonth(firstOfMonth(added[0]?.date ?? r.startDate));
  };

  const removePattern = () => {
    const r = checkedRule();
    if (!r) return;
    const removed = calendar.dates.filter((a) => a.date >= today && ruleMatches(r, a.date));
    emit({
      dates: calendar.dates.filter((a) => !removed.includes(a)),
      rules: calendar.rules.filter((x) => !samePattern(x, r)),
    });
    setMessage({ text: `${removed.length} date${removed.length === 1 ? '' : 's'} removed. Save the show to apply.` });
  };

  const clearUpcoming = () => {
    emit({ dates: calendar.dates.filter((a) => a.date < today), rules: [] });
    setActive(null);
    setMessage({ text: 'Upcoming dates cleared. Save the show to apply.' });
  };

  const toggleDay = (date: string) => {
    if (byDate.get(date)?.media) {
      // Never drop an uploaded file on a stray click: remove it from the editor.
      setActive(date);
      setMessage({ text: 'This day has audio: use “Remove this day” below to remove it.', error: true });
      return;
    }
    if (byDate.has(date)) {
      emit({ ...calendar, dates: calendar.dates.filter((a) => a.date !== date) });
      if (active === date) setActive(null);
      return;
    }
    if (!rule.startTime || !rule.endTime || rule.startTime === rule.endTime) {
      setMessage({ text: 'Set a start and an end time above first.', error: true });
      return;
    }
    emit({ ...calendar, dates: mergeDates(calendar.dates, [{ date, start: rule.startTime, end: rule.endTime }]) });
  };

  const setTimes = (date: string, times: Partial<Airing>) =>
    emit({ ...calendar, dates: calendar.dates.map((a) => (a.date === date ? { ...a, ...times } : a)) });

  const setMedia = (date: string, media: AiringMedia | undefined) =>
    emit({
      ...latest.current,
      dates: latest.current.dates.map((a) => {
        if (a.date !== date) return a;
        const { media: _old, ...rest } = a;
        return media ? { ...rest, media } : rest;
      }),
    });

  const setTitle = (date: string, title: string) =>
    emit({
      ...latest.current,
      dates: latest.current.dates.map((a) => {
        if (a.date !== date) return a;
        const { title: _old, ...rest } = a;
        return title ? { ...rest, title } : rest;
      }),
    });

  const setImage = (date: string, image: AiringImage | undefined) =>
    emit({
      ...latest.current,
      dates: latest.current.dates.map((a) => {
        if (a.date !== date) return a;
        const { image: _old, ...rest } = a;
        return image ? { ...rest, image } : rest;
      }),
    });

  const removeDay = (date: string) => {
    emit({ ...calendar, dates: calendar.dates.filter((a) => a.date !== date) });
    setActive(null);
  };

  const activeAiring = active ? byDate.get(active) : undefined;
  const withAudio = upcoming.filter((a) => a.media).length;
  const listed = onlyMissing ? upcoming.filter((a) => !a.media) : upcoming;
  const editDay = (date: string) => {
    setActive(date);
    setMonth(firstOfMonth(date));
  };

  return (
    <Field.Root name={name} hint={hint} error={error} required={required}>
      <Field.Label>{label}</Field.Label>

      <Panel>
        <Flex gap={4} wrap="wrap" alignItems="flex-end">
          <Box width="140px">
            <Field.Root name={`${name}.repeat`}>
              <Field.Label>Repeats</Field.Label>
              <SingleSelect
                value={rule.repeat}
                disabled={disabled}
                onChange={(v) => patch({ repeat: v === 'monthly' ? 'monthly' : 'weekly' })}
              >
                <SingleSelectOption value="weekly">Every week</SingleSelectOption>
                <SingleSelectOption value="monthly">Monthly</SingleSelectOption>
              </SingleSelect>
            </Field.Root>
          </Box>
          <Box width="120px">
            <Field.Root name={`${name}.startTime`}>
              <Field.Label>Starts at</Field.Label>
              <TimePicker
                step={5}
                value={rule.startTime}
                disabled={disabled}
                onChange={(t) => patch({ startTime: hhmm(t) })}
              />
            </Field.Root>
          </Box>
          <Box width="120px">
            <Field.Root name={`${name}.endTime`}>
              <Field.Label>Ends at</Field.Label>
              <TimePicker step={5} value={rule.endTime} disabled={disabled} onChange={(t) => patch({ endTime: hhmm(t) })} />
            </Field.Root>
          </Box>
          <Box width="170px">
            <Field.Root name={`${name}.startDate`}>
              <Field.Label>From</Field.Label>
              <DatePicker
                value={rule.startDate ? toDate(rule.startDate) : undefined}
                disabled={disabled}
                onChange={(d) => patch({ startDate: d ? fromDate(d) : '' })}
                locale="en-GB"
              />
            </Field.Root>
          </Box>
          <Box width="170px">
            <Field.Root name={`${name}.endDate`}>
              <Field.Label>Until</Field.Label>
              <DatePicker
                value={rule.endDate ? toDate(rule.endDate) : undefined}
                disabled={disabled}
                onChange={(d) => patch({ endDate: d ? fromDate(d) : '' })}
                locale="en-GB"
              />
            </Field.Root>
          </Box>
        </Flex>

        <Flex gap={6} wrap="wrap" alignItems="flex-end" paddingTop={4}>
          <Chips
            label="Days"
            options={DAYS}
            selected={rule.days}
            disabled={disabled}
            onChange={(days) => patch({ days })}
          />
          {rule.repeat === 'monthly' && (
            <>
              <Chips
                label="Weeks of the month"
                options={WEEKS}
                selected={rule.weeks ?? []}
                disabled={disabled}
                onChange={(weeks) => patch({ weeks })}
              />
              <Box width="140px">
                <Field.Root name={`${name}.everyMonths`} hint='Counted from "From"'>
                  <Field.Label>Every … months</Field.Label>
                  <NumberInput
                    value={rule.everyMonths ?? 1}
                    disabled={disabled}
                    onValueChange={(n) => patch({ everyMonths: n ?? 1 })}
                  />
                  <Field.Hint />
                </Field.Root>
              </Box>
            </>
          )}
        </Flex>

        <Flex gap={2} paddingTop={4} wrap="wrap" alignItems="center">
          <Button type="button" disabled={disabled} onClick={addPattern}>
            Add these dates
          </Button>
          <Button type="button" variant="tertiary" disabled={disabled} onClick={removePattern}>
            Remove these dates
          </Button>
          {message && (
            <Typography variant="pi" textColor={message.error ? 'danger600' : 'success600'}>
              {message.text}
            </Typography>
          )}
        </Flex>
      </Panel>

      <Box paddingTop={4}>
        <Flex justifyContent="space-between" alignItems="center" paddingBottom={2}>
          <Flex gap={2}>
            <Button
              type="button"
              variant="tertiary"
              size="S"
              aria-label="Previous month"
              onClick={() => setMonth(addMonths(month, -1))}
            >
              <ChevronLeft />
            </Button>
            <Button type="button" variant="tertiary" size="S" onClick={() => setMonth(firstOfMonth(today))}>
              Today
            </Button>
            <Button
              type="button"
              variant="tertiary"
              size="S"
              aria-label="Next month"
              onClick={() => setMonth(addMonths(month, 1))}
            >
              <ChevronRight />
            </Button>
          </Flex>
          <Typography variant="pi" textColor="neutral600">
            {upcoming.length} upcoming airing{upcoming.length === 1 ? '' : 's'} · click a day to add or remove it, its
            time to change it
          </Typography>
        </Flex>

        <Flex gap={6} wrap="wrap" alignItems="flex-start">
          {Array.from({ length: MONTHS_SHOWN }, (_, i) => addMonths(month, i)).map((m) => (
            <MonthGrid
              key={m}
              month={m}
              today={today}
              byDate={byDate}
              active={active}
              disabled={disabled}
              onToggle={toggleDay}
              onEdit={setActive}
            />
          ))}
        </Flex>

        {activeAiring && (
          <Panel style={{ marginTop: 12 }}>
            <Flex gap={4} alignItems="flex-end" wrap="wrap">
              <Box paddingBottom={2}>
                <Typography fontWeight="bold">{longDay(activeAiring.date)}</Typography>
              </Box>
              <Box width="120px">
                <Field.Root name={`${name}.activeStart`}>
                  <Field.Label>Starts at</Field.Label>
                  <TimePicker
                    step={5}
                    value={activeAiring.start}
                    disabled={disabled}
                    onChange={(t) => t && setTimes(activeAiring.date, { start: hhmm(t) })}
                  />
                </Field.Root>
              </Box>
              <Box width="120px">
                <Field.Root name={`${name}.activeEnd`}>
                  <Field.Label>Ends at</Field.Label>
                  <TimePicker
                    step={5}
                    value={activeAiring.end}
                    disabled={disabled}
                    onChange={(t) => t && setTimes(activeAiring.date, { end: hhmm(t) })}
                  />
                </Field.Root>
              </Box>
              <Button type="button" variant="danger-light" disabled={disabled} onClick={() => removeDay(activeAiring.date)}>
                Remove this day
              </Button>
              <Button type="button" variant="tertiary" onClick={() => setActive(null)}>
                Done
              </Button>
            </Flex>
          </Panel>
        )}

        {upcoming.length > 0 && (
          <Box paddingTop={6}>
            <Flex gap={3} alignItems="center" wrap="wrap" paddingBottom={2}>
              <Typography fontWeight="bold">Upcoming airings</Typography>
              <Typography variant="pi" textColor="neutral600">
                {upcoming.length} · {withAudio} with audio · {upcoming.length - withAudio} without
              </Typography>
              <Box marginLeft="auto">
                <Button
                  type="button"
                  size="S"
                  variant={onlyMissing ? 'default' : 'tertiary'}
                  aria-pressed={onlyMissing}
                  onClick={() => setOnlyMissing((v) => !v)}
                >
                  Only without audio
                </Button>
              </Box>
            </Flex>
            <Typography variant="pi" textColor="neutral500">
              Files go straight to AzuraCast; save the show to keep them. Each one plays at its airing, then joins the “Rediffusions” rotation.
            </Typography>
            <AiringList>
              {listed.length === 0 && (
                <Typography variant="pi" textColor="neutral600">
                  Every upcoming airing has its audio.
                </Typography>
              )}
              {listed.map((a, i) => (
                <div key={a.date}>
                  {(i === 0 || listed[i - 1].date.slice(0, 7) !== a.date.slice(0, 7)) && (
                    <MonthLabel>
                      <Typography variant="sigma" textColor="neutral600">
                        {monthTitle(`${a.date.slice(0, 7)}-01`)}
                      </Typography>
                    </MonthLabel>
                  )}
                  <AiringRow $active={active === a.date}>
                    <DateButton type="button" title="Change times or remove" onClick={() => editDay(a.date)}>
                      <Typography fontWeight="semiBold" textColor="neutral800">
                        {shortDay(a.date)}
                      </Typography>
                      <Typography variant="pi" textColor="neutral600">
                        {a.start}–{a.end}
                      </Typography>
                    </DateButton>
                    <ImageField
                      image={a.image}
                      disabled={disabled}
                      onChange={(image) => setImage(a.date, image)}
                    />
                    <TitleField
                      value={a.title ?? ''}
                      disabled={disabled}
                      onChange={(title) => setTitle(a.date, title)}
                    />
                    <AudioField
                      airing={a}
                      disabled={disabled}
                      onChange={(media) => setMedia(a.date, media)}
                    />
                  </AiringRow>
                </div>
              ))}
            </AiringList>
          </Box>
        )}

        <Flex gap={2} wrap="wrap" alignItems="center" paddingTop={4}>
          <Typography variant="pi" textColor="neutral600">
            Regular slot shown on the site:
          </Typography>
          {calendar.rules.length === 0 && (
            <Typography variant="pi" textColor="neutral500">
              none (added with “Add these dates”)
            </Typography>
          )}
          {calendar.rules.map((r, i) => (
            <Tag
              key={`${describeRule(r)}${i}`}
              icon={<Cross />}
              disabled={disabled}
              label="Stop showing this slot (dates stay)"
              onClick={() => emit({ ...calendar, rules: calendar.rules.filter((_, j) => j !== i) })}
            >
              {`${describeRule(r)} · until ${r.endDate}`}
            </Tag>
          ))}
          {upcoming.length > 0 && (
            <Box marginLeft="auto">
              <Button type="button" variant="danger-light" size="S" disabled={disabled} onClick={clearUpcoming}>
                Clear upcoming dates
              </Button>
            </Box>
          )}
        </Flex>
      </Box>

      <Field.Hint />
      <Field.Error />
    </Field.Root>
  );
}

// ---- pieces -------------------------------------------------------------------

/** Chunk size of airing audio uploads (AzuraCast takes up to 50 MB per request). */
const CHUNK_BYTES = 10 * 1024 * 1024;
const AUDIO_TYPES = '.mp3,.ogg,.oga,.opus,.flac,.m4a,.aac,.wav';

/** 3725 → "1 h 02", 150 → "2 min". */
const duration = (s?: number) => {
  if (!s) return '';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${pad(m)}` : `${Math.max(1, m)} min`;
};

const errorMessage = (err: unknown) => {
  const e = err as { response?: { data?: { error?: { message?: string } } }; message?: string };
  return e?.response?.data?.error?.message || e?.message || String(err);
};

/**
 * Audio of one airing: uploaded in chunks through Strapi to AzuraCast, which
 * keeps the file; the airing only stores its media ID. Saved with the show.
 */
type LibraryAsset = { id: number; url: string; name?: string; mime?: string };

/**
 * This airing's image (Strapi media library, via its own picker dialog):
 * replaces the show cover in the player and as AzuraCast album art.
 */
function ImageField({
  image,
  disabled,
  onChange,
}: {
  image?: AiringImage;
  disabled?: boolean;
  onChange: (image: AiringImage | undefined) => void;
}) {
  const components = useStrapiApp('AiringImage', (state) => state.components);
  const MediaLibraryDialog = components['media-library'] as unknown as React.ComponentType<{
    allowedTypes?: Array<string>;
    onClose: () => void;
    onSelectAssets: (assets: Array<LibraryAsset>) => void;
  }>;
  const [open, setOpen] = useState(false);
  return (
    <Flex gap={1} alignItems="center" style={{ flex: 'none' }}>
      <ThumbButton
        type="button"
        disabled={disabled}
        title={image ? `Image: ${image.name ?? 'airing image'} · click to change` : 'Add an image (else the show cover is used)'}
        aria-label={image ? 'Change the airing image' : 'Add an airing image'}
        onClick={() => setOpen(true)}
      >
        {image ? <img src={image.url} alt="" /> : <ImageIcon />}
      </ThumbButton>
      {image && (
        <IconButtonSmall type="button" disabled={disabled} aria-label="Remove the airing image" title="Remove the image" onClick={() => onChange(undefined)}>
          <Cross />
        </IconButtonSmall>
      )}
      {open && MediaLibraryDialog && (
        <MediaLibraryDialog
          allowedTypes={['images']}
          onClose={() => setOpen(false)}
          onSelectAssets={(assets) => {
            const asset = assets[0];
            if (asset) onChange({ id: asset.id, url: asset.url, ...(asset.name ? { name: asset.name } : {}) });
            setOpen(false);
          }}
        />
      )}
    </Flex>
  );
}

/**
 * This airing's own title ("Capon invite Eendracht"): shown on air instead of
 * "Diffusion du <date>". Edited locally and applied on blur/Enter, so typing
 * isn't fought by the value cleanup (trimmed spaces).
 */
function TitleField({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled?: boolean;
  onChange: (title: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const title = draft.trim().replace(/\s+/g, ' ').slice(0, AIRING_TITLE_MAX);
    if (title !== value) onChange(title);
    else setDraft(value);
  };
  return (
    <Box width="260px" style={{ flex: 'none' }}>
      <TextInput
        aria-label="Airing title"
        placeholder="Title (optional)"
        size="S"
        value={draft}
        maxLength={AIRING_TITLE_MAX}
        disabled={disabled}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
        }}
      />
    </Box>
  );
}

function AudioField({
  airing,
  disabled,
  onChange,
}: {
  airing: Airing;
  disabled?: boolean;
  onChange: (media: AiringMedia | undefined) => void;
}) {
  // Not useFetchClient: it aborts requests when the row unmounts (filter
  // toggled, list re-rendered); an upload must outlive its row.
  const { post, get } = getFetchClient();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Signed stream URL while the preview player is open. */
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const mediaId = airing.media?.id;
  useEffect(() => setPreviewSrc(null), [mediaId]);

  const togglePreview = async () => {
    if (previewSrc) return setPreviewSrc(null);
    if (!mediaId) return;
    setError(null);
    try {
      const res = await get<{ url: string }>(`/azuracast/airing-audio/${mediaId}/preview`);
      setPreviewSrc(res.data.url);
    } catch (err) {
      setError(`Preview failed: ${errorMessage(err)}`);
    }
  };

  const sendChunk = async (form: FormData) => {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await post<{ done: boolean; media?: AiringMedia }>('/azuracast/airing-audio', form);
        return res.data;
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (attempt >= 3 || status === 400 || status === 401 || status === 403 || status === 503) throw err;
        await new Promise((r) => setTimeout(r, 1000 * attempt));
      }
    }
  };

  const upload = async (file: File) => {
    setError(null);
    setProgress(0);
    try {
      const identifier = crypto.randomUUID();
      const chunks = Math.max(1, Math.ceil(file.size / CHUNK_BYTES));
      for (let i = 1; i <= chunks; i++) {
        const form = new FormData();
        form.set('identifier', identifier);
        form.set('index', String(i));
        form.set('chunks', String(chunks));
        form.set('size', String(file.size));
        form.set('name', file.name);
        form.set('date', airing.date);
        form.set('chunk', file.slice((i - 1) * CHUNK_BYTES, i * CHUNK_BYTES), file.name);
        const data = await sendChunk(form);
        setProgress(i / chunks);
        if (data.done && data.media) {
          onChange(data.media);
          setProgress(null);
          return;
        }
      }
      throw new Error('the upload did not complete');
    } catch (err) {
      setError(`Upload failed: ${errorMessage(err)}`);
      setProgress(null);
    }
  };

  const uploading = progress !== null;
  return (
    <Flex gap={3} alignItems="center" wrap="wrap" flex="1">
      {airing.media ? (
        <Typography variant="pi">
          ♪ {airing.media.name || `AzuraCast file #${airing.media.id}`}
          {airing.media.duration ? ` · ${duration(airing.media.duration)}` : ''}
        </Typography>
      ) : (
        !uploading && (
          <Typography variant="pi" textColor="neutral500">
            No audio
          </Typography>
        )
      )}
      {uploading && (
        <Typography variant="pi" textColor="primary600">
          Uploading to AzuraCast… {Math.round((progress ?? 0) * 100)}%
        </Typography>
      )}
      <input
        ref={input}
        type="file"
        accept={AUDIO_TYPES}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void upload(file);
        }}
      />
      {previewSrc && (
        <audio
          controls
          autoPlay
          src={previewSrc}
          style={{ height: 32 }}
          onError={() => {
            setPreviewSrc(null);
            setError('Preview failed: AzuraCast could not serve the file.');
          }}
        />
      )}
      <Box marginLeft="auto" />
      {airing.media && (
        <Button type="button" size="S" variant="tertiary" disabled={uploading} onClick={() => void togglePreview()}>
          {previewSrc ? 'Close player' : 'Listen'}
        </Button>
      )}
      <Button
        type="button"
        size="S"
        variant={airing.media ? 'tertiary' : 'secondary'}
        disabled={disabled || uploading}
        onClick={() => input.current?.click()}
      >
        {airing.media ? 'Replace file' : 'Upload a file'}
      </Button>
      {airing.media && (
        <Button type="button" size="S" variant="tertiary" disabled={disabled || uploading} onClick={() => onChange(undefined)}>
          Remove file
        </Button>
      )}
      {error && (
        <Typography variant="pi" textColor="danger600">
          {error}
        </Typography>
      )}
    </Flex>
  );
}

function Chips({
  label,
  options,
  selected,
  disabled,
  onChange,
}: {
  label: string;
  options: Array<{ value: number; label: string }>;
  selected: Array<number>;
  disabled?: boolean;
  onChange: (next: Array<number>) => void;
}) {
  const toggle = (v: number) => onChange(selected.includes(v) ? selected.filter((s) => s !== v) : [...selected, v]);
  return (
    <Flex direction="column" alignItems="flex-start" gap={1}>
      <Typography variant="pi" fontWeight="bold">
        {label}
      </Typography>
      <Flex gap={1} wrap="wrap">
        {options.map((o) => {
          const on = selected.includes(o.value);
          return (
            <Button
              key={o.value}
              type="button"
              size="S"
              variant={on ? 'default' : 'tertiary'}
              aria-pressed={on}
              disabled={disabled}
              onClick={() => toggle(o.value)}
              style={{ minWidth: 52, justifyContent: 'center' }}
            >
              {o.label}
            </Button>
          );
        })}
      </Flex>
    </Flex>
  );
}

function MonthGrid({
  month,
  today,
  byDate,
  active,
  disabled,
  onToggle,
  onEdit,
}: {
  month: string;
  today: string;
  byDate: Map<string, Airing>;
  active: string | null;
  disabled?: boolean;
  onToggle: (date: string) => void;
  onEdit: (date: string) => void;
}) {
  const blanks = isoWeekday(month) - 1;
  const days = Array.from({ length: daysInMonth(month) }, (_, i) => `${month.slice(0, 8)}${pad(i + 1)}`);
  return (
    <Box>
      <Box paddingBottom={2}>
        <Typography fontWeight="bold">{monthTitle(month)}</Typography>
      </Box>
      <Grid>
        {DAYS.map((d) => (
          <Typography key={d.value} variant="pi" textColor="neutral500" textAlign="center">
            {d.label}
          </Typography>
        ))}
        {Array.from({ length: blanks }, (_, i) => (
          <span key={`blank${i}`} />
        ))}
        {days.map((date) => {
          const airing = byDate.get(date);
          const past = date < today;
          return (
            <Cell key={date} $on={Boolean(airing)} $past={past} $active={active === date} $today={date === today}>
              <DayButton
                type="button"
                disabled={disabled || past}
                aria-pressed={Boolean(airing)}
                aria-label={`${longDay(date)}${airing ? `, ${airing.start}–${airing.end}` : ''}`}
                onClick={() => onToggle(date)}
              >
                {Number(date.slice(8))}
              </DayButton>
              {airing && (
                <TimeButton
                  type="button"
                  disabled={disabled || past}
                  title={`${airing.start}–${airing.end}${airing.media ? ` · audio: ${airing.media.name}` : ''} · click to change`}
                  onClick={() => onEdit(date)}
                >
                  {airing.start}
                  {airing.media ? ' ♪' : ''}
                </TimeButton>
              )}
            </Cell>
          );
        })}
      </Grid>
    </Box>
  );
}

const Panel = styled.div`
  padding: ${({ theme }) => theme.spaces[4]};
  border: 1px solid ${({ theme }) => theme.colors.neutral200};
  border-radius: ${({ theme }) => theme.borderRadius};
  background: ${({ theme }) => theme.colors.neutral100};
`;

const AiringList = styled.div`
  margin-top: ${({ theme }) => theme.spaces[3]};
  border: 1px solid ${({ theme }) => theme.colors.neutral200};
  border-radius: ${({ theme }) => theme.borderRadius};
  background: ${({ theme }) => theme.colors.neutral0};
  padding: ${({ theme }) => theme.spaces[2]} ${({ theme }) => theme.spaces[4]};
`;

const MonthLabel = styled.div`
  padding: ${({ theme }) => theme.spaces[3]} 0 ${({ theme }) => theme.spaces[1]};
`;

const AiringRow = styled.div<{ $active: boolean }>`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.spaces[4]};
  min-height: 44px;
  padding: ${({ theme }) => theme.spaces[1]} ${({ theme }) => theme.spaces[2]};
  border-top: 1px solid ${({ theme }) => theme.colors.neutral150};
  border-radius: ${({ theme }) => theme.borderRadius};
  background: ${({ theme, $active }) => ($active ? theme.colors.primary100 : 'transparent')};
`;

const ThumbButton = styled.button`
  width: 36px;
  height: 36px;
  flex: none;
  display: grid;
  place-items: center;
  padding: 0;
  overflow: hidden;
  cursor: pointer;
  border: 1px dashed ${({ theme }) => theme.colors.neutral300};
  border-radius: ${({ theme }) => theme.borderRadius};
  background: ${({ theme }) => theme.colors.neutral100};
  color: ${({ theme }) => theme.colors.neutral600};

  &:has(img) {
    border-style: solid;
  }
  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  &:disabled {
    cursor: default;
    opacity: 0.6;
  }
`;

const IconButtonSmall = styled.button`
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  background: none;
  cursor: pointer;
  color: ${({ theme }) => theme.colors.neutral500};

  svg {
    width: 10px;
    height: 10px;
  }
  &:hover {
    color: ${({ theme }) => theme.colors.danger600};
  }
`;

const DateButton = styled.button`
  width: 150px;
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  border: 0;
  background: transparent;
  color: ${({ theme }) => theme.colors.neutral800};
  cursor: pointer;
  text-align: left;
  &:hover span:first-child {
    text-decoration: underline;
  }
`;

const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(7, 52px);
  gap: 4px;
`;

const Cell = styled.div<{ $on: boolean; $past: boolean; $active: boolean; $today: boolean }>`
  height: 48px;
  display: flex;
  flex-direction: column;
  border-radius: ${({ theme }) => theme.borderRadius};
  border: 1px solid
    ${({ theme, $on, $active, $today }) =>
      $active ? theme.colors.neutral800 : $on ? theme.colors.primary600 : $today ? theme.colors.primary200 : theme.colors.neutral200};
  background: ${({ theme, $on }) => ($on ? theme.colors.primary600 : theme.colors.neutral0)};
  color: ${({ theme, $on }) => ($on ? theme.colors.neutral0 : theme.colors.neutral800)};
  opacity: ${({ $past }) => ($past ? 0.45 : 1)};
  overflow: hidden;
  font-weight: ${({ $today }) => ($today ? 700 : 400)};

  button {
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  button:disabled {
    cursor: default;
  }
`;

const DayButton = styled.button`
  flex: 1;
  font-size: 1.3rem;
  &:hover:not(:disabled) {
    background: ${({ theme }) => theme.colors.primary100} !important;
    color: ${({ theme }) => theme.colors.primary700} !important;
  }
`;

const TimeButton = styled.button`
  font-size: 1.1rem;
  padding-bottom: 3px;
  text-decoration: underline dotted;
`;
