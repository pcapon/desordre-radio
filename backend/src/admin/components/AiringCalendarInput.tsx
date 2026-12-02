import { useMemo, useState, type ReactNode } from 'react';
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
  TimePicker,
  Typography,
} from '@strapi/design-system';
import { ChevronLeft, ChevronRight, Cross } from '@strapi/icons';
import {
  addMonths,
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
 * that one airing. Only the dates go to AzuraCast; applied patterns are kept to
 * show the show's regular slot on the site.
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

  const emit = (next: Calendar) => onChange(name, next);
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

  const activeAiring = active ? byDate.get(active) : undefined;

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
              <Button type="button" variant="danger-light" disabled={disabled} onClick={() => toggleDay(activeAiring.date)}>
                Remove this day
              </Button>
              <Button type="button" variant="tertiary" onClick={() => setActive(null)}>
                Done
              </Button>
            </Flex>
          </Panel>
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
                  title={`${airing.start}–${airing.end} · click to change`}
                  onClick={() => onEdit(date)}
                >
                  {airing.start}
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
