'use client';
import {
  Archive,
  ArrowClockwise,
  ArrowLeftRight,
  ArrowRepeat,
  ArrowReturnLeft,
  BarChartFill,
  BoxArrowLeft,
  BoxArrowRight,
  GearFill,
  GridFill,
  PhoneFill,
  PieChartFill,
  Speedometer2,
  KeyFill,
  CalendarWeek,
  Brush,
  BroadcastPin,
  CalendarEvent,
  CartFill,
  CashCoin,
  CashStack,
  CheckCircleFill,
  ClipboardData,
  ClockFill,
  ClockHistory,
  CupHotFill,
  DashCircleFill,
  DoorOpenFill,
  Download,
  Droplet,
  EmojiSmileFill,
  ExclamationTriangleFill,
  EyeSlashFill,
  EyeFill,
  Clipboard,
  FileEarmarkExcelFill,
  Fire,
  FolderFill,
  GeoAltFill,
  GiftFill,
  GraphUpArrow,
  HourglassSplit,
  HouseFill,
  InfoCircleFill,
  JournalText,
  LightningChargeFill,
  LockFill,
  Magic,
  MegaphoneFill,
  MoonStarsFill,
  PencilFill,
  PencilSquare,
  PeopleFill,
  PersonFill,
  PersonVcardFill,
  PiggyBankFill,
  PlayFill,
  PlusLg,
  QrCode,
  Scissors,
  ShareFill,
  ShieldLockFill,
  Shop,
  SkipForwardFill,
  Stars,
  Stopwatch,
  SunFill,
  TicketPerforatedFill,
  Translate,
  TrashFill,
  UmbrellaFill,
  WalletFill,
  WifiOff,
  Wind,
  XLg,
  type IconProps,
  ChevronDown,
  Whatsapp,
  Bag,
  Trophy,
  Dice5,
  QuestionCircleFill,
  Bullseye,
  MicFill,
  VolumeUpFill,
  StopFill,
  Funnel,
  Tags,
  Briefcase,
} from 'react-bootstrap-icons';
import { cx } from '@/lib/format';

/** Central icon registry (Bootstrap Icons). Use names, never emojis. */
export const ICONS = {
  shop: Shop,
  location: GeoAltFill,
  clock: ClockFill,
  history: ClockHistory,
  fire: Fire,
  gift: GiftFill,
  scissors: Scissors,
  calendar: CalendarEvent,
  chair: PersonFill,
  barber: PersonVcardFill,
  coffee: CupHotFill,
  door: DoorOpenFill,
  leave: BoxArrowLeft,
  lock: LockFill,
  people: PeopleFill,
  bolt: LightningChargeFill,
  ticket: TicketPerforatedFill,
  offline: WifiOff,
  refresh: ArrowClockwise,
  stopwatch: Stopwatch,
  wallet: WalletFill,
  coin: CashCoin,
  cash: CashStack,
  hourglass: HourglassSplit,
  switch: ArrowLeftRight,
  share: ShareFill,
  call: MegaphoneFill,
  plus: PlusLg,
  play: PlayFill,
  check: CheckCircleFill,
  skip: SkipForwardFill,
  x: XLg,
  edit: PencilFill,
  write: PencilSquare,
  vacation: UmbrellaFill,
  back: ArrowReturnLeft,
  warning: ExclamationTriangleFill,
  cart: CartFill,
  ledger: JournalText,
  info: InfoCircleFill,
  chart: BarChartFill,
  home: HouseFill,
  logs: ClipboardData,
  folder: FolderFill,
  live: BroadcastPin,
  excel: FileEarmarkExcelFill,
  download: Download,
  archive: Archive,
  growth: GraphUpArrow,
  qr: QrCode,
  trash: TrashFill,
  regenerate: ArrowRepeat,
  owner: ShieldLockFill,
  minus: DashCircleFill,
  piggy: PiggyBankFill,
  moon: MoonStarsFill,
  sun: SunFill,
  hidden: EyeSlashFill,
  eye: EyeFill,
  eyeOff: EyeSlashFill,
  copy: Clipboard,
  language: Translate,
  gear: GearFill,
  grid: GridFill,
  logout: BoxArrowRight,
  phone: PhoneFill,
  pie: PieChartFill,
  gauge: Speedometer2,
  key: KeyFill,
  week: CalendarWeek,
  // service bubbles
  brush: Brush,
  magic: Magic,
  wind: Wind,
  kid: EmojiSmileFill,
  droplet: Droplet,
  stars: Stars,
  chevron: ChevronDown,
  whatsapp: Whatsapp,
  bag: Bag,
  trophy: Trophy,
  dice: Dice5,
  question: QuestionCircleFill,
  wheel: Bullseye,
  mic: MicFill,
  speaker: VolumeUpFill,
  stop: StopFill,
  filter: Funnel,
  tags: Tags,
  work: Briefcase,
} satisfies Record<string, React.ComponentType<IconProps>>;

export type IconName = keyof typeof ICONS;

/** Icons the owner can pick for a service bubble. */
export const SERVICE_ICONS: IconName[] = ['scissors', 'brush', 'magic', 'wind', 'kid', 'droplet', 'stars', 'gift'];

/** Older rows may still hold an emoji in service_bubbles.emoji → map to an icon name. */
const LEGACY: Record<string, IconName> = { '✂️': 'scissors', '🧔': 'brush', '🧖': 'magic', '💨': 'wind', '👦': 'kid' };

export function serviceIcon(value: string | null | undefined): IconName {
  if (value && value in ICONS) return value as IconName;
  if (value && LEGACY[value]) return LEGACY[value];
  return 'scissors';
}

/** Flat inline icon (buttons, labels, text). */
export function Ico({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  const C = ICONS[name];
  return <C size={size} className={cx('inline-block shrink-0', className)} aria-hidden />;
}

export type Tone = 'amber' | 'green' | 'red' | 'blue' | 'violet' | 'zinc' | 'sky';

/** 3D icon tile: glossy gradient, top highlight, inner shade and drop shadow. */
export function Icon3D({
  name,
  tone = 'amber',
  size = 'md',
  className,
}: {
  name: IconName;
  tone?: Tone;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const C = ICONS[name];
  const dims = { xs: ['h-6 w-6 rounded-lg', 12], sm: ['h-8 w-8 rounded-xl', 15], md: ['h-11 w-11 rounded-2xl', 20], lg: ['h-14 w-14 rounded-2xl', 26], xl: ['h-20 w-20 rounded-3xl', 38] }[size] as [string, number];
  return (
    <span className={cx('icon3d', `icon3d-${tone}`, dims[0], className)} aria-hidden>
      <C size={dims[1]} />
    </span>
  );
}
