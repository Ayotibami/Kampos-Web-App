/**
 * Single icon surface for the app. Re-exporting from lucide-react here keeps the
 * rest of the codebase decoupled from the icon library (easy to swap later).
 */
export {
  ArrowLeft,
  ArrowRight,
  Search,
  X,
  Menu,
  Camera,
  Clapperboard,
  Check,
  Image as ImageIcon,
  Send,
  Megaphone as BroadcastsIconFill,
  MessageCircle,
  Plus,
  Heart,
  Flame,
  Trash2,
  RefreshCw,
  Video,
  SwitchCamera,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Eye,
  EyeOff,
  LogOut,
  Sticker,
  Lock,
  Wifi,
  WifiOff,
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  Ghost as AnonymousIconFill,
  Feather as KornerIconFill,
  Bell,
  CheckCheck,
  Sparkles,
  Moon,
} from "lucide-react";

// Phosphor, fill-weight — bolder/playfuller than lucide's thin stroke. This
// is the app's one "expressive" icon set: the gist card's pop-out action
// menu (share/quote/report), its footer metrics, its video controls
// (mute/play), AND the top navigation (settings, theme toggle) all draw from
// here now, so nothing in the app reads as a mismatched icon style.
export {
  PaperPlaneTilt as ShareIconFill,
  PaperPlaneRight as SendIconFill,
  Flag as FlagIconFill,
  DotsThreeOutlineVertical as DotsIconFill,
  ChatCircle as CommentIconFill,
  Smiley as ReactionIconFill,
  Eye as ViewIconFill,
  Fire as FlameIconFill,
  GearSix as SettingsIconFill,
  Sun as SunIconFill,
  Moon as MoonIconFill,
  SpeakerHigh as VolumeIconFill,
  Link as LinkIconFill,
  WhatsappLogo as WhatsappLogoFill,
  XLogo as XLogoFill,
  FacebookLogo as FacebookLogoFill,
  SpeakerX as MuteIconFill,
  Play as PlayIconFill,
  Pause as PauseIconFill,
  ArrowsOut as ExpandIconFill,
  Camera as CameraIconFill,
  Image as ImageIconFill,
  PencilSimple as EditIconFill,
  TrashSimple as DeleteIconFill,
  // Admin profile actions (/villagepeople/profiles/[type]/[avitag]) — one
  // icon per toggle regardless of which state it's currently in, same
  // "icon stays, label/color flips" pattern AdminSpotCard's Take Down
  // button already uses.
  SealCheck as VerifyIconFill,
  Prohibit as BanIconFill,
  Palette as PaletteIconFill,
  UserGear as ProfileIconFill,
  LockKey as AccountIconFill,
  ShieldCheck as LegalIconFill,
  FileText as TermsIconFill,
  Star as SupportIconFill,
  Bug as BugIconFill,
  Lightbulb as FeatureIconFill,
  Phone as PhoneIconFill,
  ClockCounterClockwise as SupportCentreIconFill,
  CaretDown as CaretDownIconFill,
  InstagramLogo as InstagramLogoFill,
  ArrowUpRight as ExternalLinkIconFill,
  UsersThree as CommunityIconFill,
  GraduationCap as CampusIconFill,
  BookOpen as MajorIconFill,
  TrendUp as LevelIconFill,
  TrendUp as TrendingIconFill,
  ChartBar as PollIconFill,
  Repeat as RepostIconFill,
  // The actual iOS share-sheet glyph (box, arrow pointing up out of it) —
  // deliberately not ShareIconFill (a paper plane) for the install-prompt
  // instructions, since that icon needs to visually match what someone
  // sees in their own Safari toolbar, not just mean "share" abstractly.
  Export as ShareBoxIconFill,
  PlusSquare as AddToHomeIconFill,
  Bell as BellIconFill,
  // Village People (/villagepeople) admin section nav icons.
  House as HQIconFill,
  Crown as AdminsIconFill,
  Gavel as ModerationIconFill,
  UsersThree as UsersIconFill,
  Newspaper as AllGistsIconFill,
  FilmStrip as AllSpotsIconFill,
  IdentificationCard as ProfilesIconFill,
  ClipboardText as AuditIconFill,
  // HQ dashboard stat cards.
  UserPlus as SignupIconFill,
  SignIn as LoginIconFill,
  ChatCircleDots as EngagementIconFill,
  Warning as PendingIconFill,
  // Video tab (/video) — bottom tab bar. Eye (not a camera glyph) so it
  // never reads as "opens the camera" the way the compose button's
  // camera+plus icon does — this one means "watch," not "record."
  Eye as VideoTabIconFill,
  // Growth dashboard (/villagepeople/growth/*) nav + controls.
  ChartLineUp as GrowthIconFill,
  Target as TargetIconFill,
  ArrowCounterClockwise as RetentionIconFill,
  GridFour as HeatmapIconFill,
  Trophy as TopListIconFill,
  CalendarBlank as CalendarIconFill,
  ArrowsLeftRight as CompareIconFill,
  FunnelSimple as FilterIconFill,
  // Activation (/villagepeople/growth/activation) and Growth Funnel
  // (/villagepeople/growth/funnel) nav + page icons.
  Rocket as ActivationIconFill,
  Funnel as FunnelIconFill,
  Timer as TimeToActionIconFill,
} from "@phosphor-icons/react";
