import type { FleaMarketItem, FleaMarketSnapshot } from "../types/tarkov";
import { getBestBuyOption } from "./economyData";
import { calculateFleaFee } from "./fleaMarket";

export type CultistRecipeCategory =
  | "figurine"
  | "quest_value"
  | "utility"
  | "container"
  | "seasonal"
  | "repeatable";

export type CultistOutputMode = "all" | "oneOf" | "pool" | "special";

export interface CultistRecipeItemRef {
  itemId: string;
  count: number;
  fallbackNameKo: string;
  noteKo?: string;
}

export interface CultistFixedRecipe {
  id: string;
  repeatable: boolean;
  category: CultistRecipeCategory;
  durationSec: number;
  durationLabelKo: string;
  inputs: CultistRecipeItemRef[];
  outputs: CultistRecipeItemRef[];
  outputMode: CultistOutputMode;
  outputPoolTotalCount?: number;
  specialOutputTextKo?: string;
  noteKo?: string;
}

export const CULTIST_RECIPE_CATEGORY_LABELS: Record<CultistRecipeCategory, string> = {
  quest_value: "퀘스트·고가치",
  figurine: "피규어",
  utility: "생활·실용",
  container: "컨테이너",
  seasonal: "시즌",
  repeatable: "반복 가능",
};

const D_6M = { durationSec: 360, durationLabelKo: "6분" } as const;
const D_11M6S = { durationSec: 666, durationLabelKo: "11분 6초" } as const;
const D_1H6M = { durationSec: 3960, durationLabelKo: "1시간 6분" } as const;
const D_11H6M = { durationSec: 39960, durationLabelKo: "11시간 6분" } as const;

// Verified EFT item IDs from json.tarkov.dev/regular/items (total: 59 unique + 7 repeatable = 66)
export const CULTIST_FIXED_RECIPES: CultistFixedRecipe[] = [
  // --- Container (2) ---
  {
    id: "u_gamma_tue_to_eod",
    repeatable: false,
    category: "container",
    ...D_6M,
    inputs: [
      { itemId: "665ee77ccf2d642e98220bca", count: 1, fallbackNameKo: "감마 컨테이너 (Unheard Edition)" },
    ],
    outputs: [
      { itemId: "5857a8bc2459772bad15db29", count: 1, fallbackNameKo: "감마 컨테이너 (EoD Edition)" },
    ],
    outputMode: "all",
  },
  {
    id: "u_kappa_desecrated",
    repeatable: false,
    category: "container",
    ...D_1H6M,
    inputs: [
      { itemId: "5c093ca986f7740a1867ab12", count: 1, fallbackNameKo: "보안 컨테이너 카파" },
    ],
    outputs: [
      { itemId: "676008db84e242067d0dc4c9", count: 1, fallbackNameKo: "카파 컨테이너 (Desecrated)" },
    ],
    outputMode: "all",
  },

  // --- Quest & High-Value (12) ---
  {
    id: "u_pointy_guy",
    repeatable: false,
    category: "quest_value",
    ...D_1H6M,
    inputs: [
      { itemId: "679b9d6390622daf9708da76", count: 1, fallbackNameKo: "Pointy guy 피규어" },
    ],
    outputs: [
      { itemId: "64d4b23dc1b37504b41ac2b6", count: 1, fallbackNameKo: "녹슨 피투성이 열쇠" },
    ],
    outputMode: "all",
  },
  {
    id: "u_labrys_notes",
    repeatable: false,
    category: "quest_value",
    ...D_1H6M,
    inputs: [
      { itemId: "679b992329acd1f2f60985a5", count: 1, fallbackNameKo: "미궁 연구 노트" },
    ],
    outputs: [
      { itemId: "679b9819a2f2dd4da9023512", count: 1, fallbackNameKo: "미궁 출입 키카드" },
    ],
    outputMode: "all",
  },
  {
    id: "u_mr_kerman_cat",
    repeatable: false,
    category: "quest_value",
    ...D_1H6M,
    inputs: [
      { itemId: "6638a5474e92f038531e210e", count: 1, fallbackNameKo: "Mr Kerman's cat hologram" },
    ],
    outputs: [
      { itemId: "6638a5474e92f038531e210e", count: 1, fallbackNameKo: "Mr Kerman's cat hologram" },
      { itemId: "5c94bbff86f7747ee735c08f", count: 1, fallbackNameKo: "랩스 출입 키카드" },
    ],
    outputMode: "all",
  },
  {
    id: "u_lightkeeper_fig",
    repeatable: false,
    category: "quest_value",
    ...D_1H6M,
    inputs: [
      { itemId: "68f25fdf928cd23ddf0471fb", count: 1, fallbackNameKo: "Lightkeeper 피규어" },
    ],
    outputs: [
      { itemId: "64d0b40fbe2eed70e254e2d4", count: 1, fallbackNameKo: "성스러운 부적 (Sacred Amulet)" },
    ],
    outputMode: "all",
  },
  {
    id: "u_mastichin_fig",
    repeatable: false,
    category: "quest_value",
    ...D_1H6M,
    inputs: [
      { itemId: "68f261f6928cd23ddf0471fd", count: 1, fallbackNameKo: "Mastichin 피규어" },
    ],
    outputs: [
      { itemId: "664d3ddfdda2e85aca370d75", count: 1, fallbackNameKo: "Voron's hideout key" },
      { itemId: "675aaab74bca0b001d02f356", count: 1, fallbackNameKo: "Note with code word Voron" },
      { itemId: "5e54f62086f774219b0f1937", count: 1, fallbackNameKo: "Raven 피규어" },
    ],
    outputMode: "all",
  },
  {
    id: "u_domontovich_ushanka",
    repeatable: false,
    category: "quest_value",
    ...D_1H6M,
    inputs: [
      { itemId: "6937f02dfd6488bb27024839", count: 1, fallbackNameKo: "Domontovich 우샨카" },
    ],
    outputs: [
      { itemId: "63a39ce4cd6db0635c1975fa", count: 1, fallbackNameKo: "자재부장 사무실 열쇠" },
      { itemId: "620109578d82e67e7911abf2", count: 1, fallbackNameKo: "ZiD SP-81 신호탄 발사기" },
      { itemId: "5d403f9186f7743cac3f229b", count: 1, fallbackNameKo: "댄 잭키엘 위스키" },
    ],
    outputMode: "all",
  },
  {
    id: "u_tank_battery",
    repeatable: false,
    category: "quest_value",
    ...D_1H6M,
    inputs: [
      { itemId: "5d03794386f77420415576f5", count: 1, fallbackNameKo: "6-STEN-140-M 탱크 배터리" },
    ],
    outputs: [
      { itemId: "6939948dc2ceb9acd7082eb2", count: 1, fallbackNameKo: "오래된 집 화장실 열쇠" },
    ],
    outputMode: "all",
  },
  {
    id: "u_cultist_fig_x5",
    repeatable: false,
    category: "quest_value",
    ...D_11H6M,
    inputs: [
      { itemId: "655c669103999d3c810c025b", count: 5, fallbackNameKo: "Cultist 피규어" },
    ],
    outputs: [
      { itemId: "5fc64ea372b0dd78d51159dc", count: 1, fallbackNameKo: "광신도의 칼 (Cultist knife)" },
    ],
    outputMode: "all",
  },
  {
    id: "u_ledx",
    repeatable: false,
    category: "quest_value",
    ...D_11H6M,
    inputs: [
      { itemId: "5c0530ee86f774697952d952", count: 1, fallbackNameKo: "LEDX 피부 투과조명기" },
    ],
    outputs: [
      { itemId: "6389c8c5dbfd5e4b95197e6b", count: 1, fallbackNameKo: "테라그룹 블루 폴더" },
    ],
    outputMode: "all",
  },
  {
    id: "u_physical_bitcoin",
    repeatable: false,
    category: "quest_value",
    ...D_11H6M,
    inputs: [
      { itemId: "59faff1d86f7746c51718c9c", count: 1, fallbackNameKo: "현물 비트코인" },
    ],
    outputs: [
      { itemId: "5e2aedd986f7746d404f3aa4", count: 2, fallbackNameKo: "GreenBat 리튬 배터리" },
      { itemId: "5c12620d86f7743f8b198b72", count: 2, fallbackNameKo: "Tetriz 휴대용 게임기" },
    ],
    outputMode: "all",
  },
  {
    id: "u_reshala_fig",
    repeatable: false,
    category: "quest_value",
    ...D_1H6M,
    inputs: [
      { itemId: "66572be36a723f7f005a066e", count: 1, fallbackNameKo: "Reshala 피규어" },
    ],
    outputs: [
      { itemId: "5b3b713c5acfc4330140bd8d", count: 1, fallbackNameKo: "황금 TT-33 권총" },
    ],
    outputMode: "all",
  },
  {
    id: "u_btr_fig",
    repeatable: false,
    category: "quest_value",
    ...D_1H6M,
    inputs: [
      { itemId: "68f2608301fb9de974058be6", count: 1, fallbackNameKo: "BTR 피규어" },
    ],
    outputs: [
      { itemId: "5d0379a886f77420407aa271", count: 1, fallbackNameKo: "OFZ 30x165mm 포탄" },
    ],
    outputMode: "all",
  },

  // --- Figurines (31) ---
  {
    id: "u_bear_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "655c652d60d0ac437100fed7", count: 1, fallbackNameKo: "BEAR 대원 피규어" },
    ],
    outputs: [
      { itemId: "590c657e86f77412b013051d", count: 1, fallbackNameKo: "Grizzly 구급상자" },
    ],
    outputMode: "all",
  },
  {
    id: "u_bd_operator_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "6ad9cd192b8132e9720f993a", count: 1, fallbackNameKo: "Black Division Operator 피규어" },
    ],
    outputs: [
      { itemId: "68947a4be4bf255d1b0ca746", count: 1, fallbackNameKo: "First Spear Siege-R (Black Division)" },
    ],
    outputMode: "all",
  },
  {
    id: "u_bd_leader_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "6ad9cce9e1f879d17605ca33", count: 1, fallbackNameKo: "Black Division Team Leader 피규어" },
    ],
    outputs: [
      { itemId: "689479a4a733b1602007e2eb", count: 1, fallbackNameKo: "Spiritus LV-119 (Black Division V1)" },
    ],
    outputMode: "all",
  },
  {
    id: "u_bd_trio_set",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "6ad9cd192b8132e9720f993a", count: 1, fallbackNameKo: "Black Division Operator 피규어" },
      { itemId: "6ad9cce9e1f879d17605ca33", count: 1, fallbackNameKo: "Black Division Team Leader 피규어" },
      { itemId: "6ad9cf0b5394c084310cac90", count: 1, fallbackNameKo: "Wedge 피규어" },
    ],
    outputs: [
      { itemId: "617aa4dd8166f034d57de9c5", count: 4, fallbackNameKo: "M18 연막 수류탄 (녹색)" },
      { itemId: "6a8c4c7999baf8bd5802f7fe", count: 1, fallbackNameKo: "Sudak-Tudak 선박 수리 키트" },
    ],
    outputMode: "all",
  },
  {
    id: "u_cultist_fig_x1",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "655c669103999d3c810c025b", count: 1, fallbackNameKo: "Cultist 피규어" },
    ],
    outputs: [
      { itemId: "635267ab3c89e2112001f826", count: 1, fallbackNameKo: "Spooky skull mask" },
    ],
    outputMode: "all",
  },
  {
    id: "u_ded_moroz_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "655c67ab0d37ca5135388f4b", count: 1, fallbackNameKo: "제드 마로스 피규어" },
    ],
    outputs: [
      { itemId: "61b9e1aaef9a1b5d6a79899a", count: 1, fallbackNameKo: "산타 가방" },
    ],
    outputMode: "all",
  },
  {
    id: "u_den_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "66572b8d80b1cd4b6a67847f", count: 1, fallbackNameKo: "Den 피규어" },
    ],
    outputs: [
      { itemId: "5bc9b9ecd4351e3bac122519", count: 1, fallbackNameKo: "Deadlyslob의 수염 기름" },
      { itemId: "62a09dd4621468534a797ac7", count: 1, fallbackNameKo: "Baddie의 붉은 수염" },
    ],
    outputMode: "pool",
    outputPoolTotalCount: 2,
  },
  {
    id: "u_elvisvista_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "690c70a2a1461a01d605a1bd", count: 1, fallbackNameKo: "Elvisvista 피규어" },
    ],
    outputs: [
      { itemId: "572b7d8524597762b472f9d1", count: 1, fallbackNameKo: "야구모자" },
      { itemId: "690c70a2a1461a01d605a1bd", count: 1, fallbackNameKo: "Elvisvista 피규어" },
    ],
    outputMode: "all",
  },
  {
    id: "u_fence_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "68f25da3b84c6e1f8a09cffb", count: 1, fallbackNameKo: "Fence 피규어" },
    ],
    outputs: [
      { itemId: "68f25da3b84c6e1f8a09cffb", count: 3, fallbackNameKo: "Fence 피규어" },
    ],
    outputMode: "all",
  },
  {
    id: "u_hideout_cat_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "68f260d7b84c6e1f8a09cffd", count: 1, fallbackNameKo: "Hideout Cat 피규어" },
    ],
    outputs: [
      { itemId: "59e3658a86f7741776641ac4", count: 1, fallbackNameKo: "고양이 조각상 (Cat figurine)" },
    ],
    outputMode: "all",
  },
  {
    id: "u_jaeger_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "68f25faa22c8979ee308f4da", count: 1, fallbackNameKo: "Jaeger 피규어" },
    ],
    outputs: [
      { itemId: "60db29ce99594040e04c4a27", count: 1, fallbackNameKo: "MTs-255-12 산탄총" },
      { itemId: "635a758bfefc88a93f021b8a", count: 1, fallbackNameKo: "Salty Dog beef sausage" },
    ],
    outputMode: "all",
  },
  {
    id: "u_killa_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "66572c82ad599021091c6118", count: 1, fallbackNameKo: "Killa 피규어" },
    ],
    outputs: [
      {
        itemId: "5c0e874186f7745dc7616606",
        count: 1,
        fallbackNameKo: "Maska-1SCh (킬라 에디션)",
        noteKo: "바이저 포함",
      },
    ],
    outputMode: "all",
  },
  {
    id: "u_mechanic_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "68f25f1201fb9de974058be4", count: 1, fallbackNameKo: "Mechanic 피규어" },
    ],
    outputs: [
      { itemId: "57347c77245977448d35f6e2", count: 2, fallbackNameKo: "너트 (Screw nuts)" },
      { itemId: "544fb5454bdc2df8738b456a", count: 1, fallbackNameKo: "Leatherman 멀티툴" },
    ],
    outputMode: "all",
  },
  {
    id: "u_mutkevich_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "655c66e40b2de553b618d4b8", count: 1, fallbackNameKo: "무트케비치 피규어" },
    ],
    outputs: [
      { itemId: "5d40407c86f774318526545a", count: 3, fallbackNameKo: "타르코프스카야 보드카" },
    ],
    outputMode: "all",
  },
  {
    id: "u_peacekeeper_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "68f25eef19a2b503d70dc291", count: 1, fallbackNameKo: "Peacekeeper 피규어" },
    ],
    outputs: [
      { itemId: "5ab8e4ed86f7742d8e50c7fa", count: 2, fallbackNameKo: "MF-UNTAR 방탄복" },
    ],
    outputMode: "all",
  },
  {
    id: "u_prapor_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "68f25c64b2b53abd200b954f", count: 1, fallbackNameKo: "Prapor 피규어" },
    ],
    outputs: [
      { itemId: "5bc9be8fd4351e00334cae6e", count: 1, fallbackNameKo: "42 시그니처 블렌드 잉글리시 티" },
    ],
    outputMode: "all",
  },
  {
    id: "u_ragman_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "68f25f3a5d977110860c3350", count: 1, fallbackNameKo: "Ragman 피규어" },
    ],
    outputs: [
      { itemId: "5ab8f85d86f7745cd93a1cf5", count: 1, fallbackNameKo: "Shemagh (초록색)" },
      { itemId: "5aa2b923e5b5b000137b7589", count: 1, fallbackNameKo: "원형 선글라스" },
      { itemId: "5aa2b9aee5b5b00015693121", count: 1, fallbackNameKo: "RayBench 선글라스" },
      { itemId: "5ab8f4ff86f77431c60d91ba", count: 1, fallbackNameKo: "고스트 발라클라바" },
    ],
    outputMode: "pool",
    outputPoolTotalCount: 4,
  },
  {
    id: "u_ryzhy_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "655c67782a1356436041c9c5", count: 1, fallbackNameKo: "Ryzhy 피규어" },
    ],
    outputs: [
      { itemId: "5ed5166ad380ab312177c100", count: 1, fallbackNameKo: "Obdolbos 주사기" },
      { itemId: "59e3577886f774176a362503", count: 1, fallbackNameKo: "설탕 팩" },
    ],
    outputMode: "all",
  },
  {
    id: "u_scav_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "655c673673a43e23e857aebd", count: 1, fallbackNameKo: "Scav 피규어" },
    ],
    outputs: [
      { itemId: "56e335e4d2720b6c058b456d", count: 1, fallbackNameKo: "스캐브 배낭" },
      { itemId: "572b7adb24597762ae139821", count: 1, fallbackNameKo: "스캐브 조끼" },
    ],
    outputMode: "pool",
    outputPoolTotalCount: 2,
  },
  {
    id: "u_skier_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "68f25eba19a2b503d70dc28f", count: 1, fallbackNameKo: "Skier 피규어" },
    ],
    outputs: [
      { itemId: "5b4329075acfc400153b78ff", count: 1, fallbackNameKo: "Pompon 털방울 모자" },
      { itemId: "56742c324bdc2d150f8b456d", count: 1, fallbackNameKo: "파손된 GPhone" },
    ],
    outputMode: "all",
  },
  {
    id: "u_tagilla_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "66572cbdad599021091c611a", count: 1, fallbackNameKo: "Tagilla 피규어" },
    ],
    outputs: [
      { itemId: "60a7ad3a0c5cb24b0134664a", count: 1, fallbackNameKo: "타길라 용접 마스크 \"Gorilla\"" },
      { itemId: "60a7ad2a2198820d95707a2e", count: 1, fallbackNameKo: "타길라 용접 마스크 \"UBEY\"" },
    ],
    outputMode: "oneOf",
  },
  {
    id: "u_therapist_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "68f25ce9b2b53abd200b9551", count: 1, fallbackNameKo: "Therapist 피규어" },
    ],
    outputs: [
      { itemId: "544fb45d4bdc2dee738b4568", count: 1, fallbackNameKo: "Salewa 응급 키트" },
    ],
    outputMode: "all",
  },
  {
    id: "u_usec_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "655c663a6689c676ce57af85", count: 1, fallbackNameKo: "USEC 대원 피규어" },
    ],
    outputs: [
      { itemId: "5c0e655586f774045612eeb2", count: 1, fallbackNameKo: "HighCom Trooper TFO 방탄복" },
    ],
    outputMode: "all",
  },
  {
    id: "u_walking_tank_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "68f26124b84c6e1f8a09cfff", count: 1, fallbackNameKo: "Walking Tank 피규어" },
    ],
    outputs: [
      { itemId: "5645bc214bdc2d363b8b4571", count: 1, fallbackNameKo: "FORT Kiver-M 헬멧" },
      { itemId: "59e7635f86f7742cbf2c1095", count: 1, fallbackNameKo: "BNTI Module-3M 방탄복" },
      { itemId: "59e7643b86f7742cbf2c109a", count: 1, fallbackNameKo: "WARTECH TV-109 + TV-106 리그" },
      { itemId: "5bf3e03b0db834001d2c4a9c", count: 1, fallbackNameKo: "AK-74 돌격소총" },
      { itemId: "5bfd297f0db834001a669119", count: 1, fallbackNameKo: "Mosin 보병 소총" },
    ],
    outputMode: "pool",
    outputPoolTotalCount: 5,
  },
  {
    id: "u_wedge_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "6ad9cf0b5394c084310cac90", count: 1, fallbackNameKo: "Wedge 피규어" },
    ],
    outputs: [
      { itemId: "69f07893e761ac1c200ae15b", count: 1, fallbackNameKo: "Model 8230 CS 가스 수류탄" },
    ],
    outputMode: "all",
  },
  {
    id: "u_xenoalien_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "679b9d55708cfcb2060b9ae3", count: 1, fallbackNameKo: "Xenoalien 피규어" },
    ],
    outputs: [
      { itemId: "590c346786f77423e50ed342", count: 1, fallbackNameKo: "제노모프 실링 폼" },
    ],
    outputMode: "all",
  },
  {
    id: "u_petya_crooker_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "679b9d43597ba2ed120c3d44", count: 1, fallbackNameKo: "Petya Crooker 피규어" },
    ],
    outputs: [
      { itemId: "62a09e974f842e1bd12da3f0", count: 1, fallbackNameKo: "사이보그 킬러 비디오" },
    ],
    outputMode: "all",
  },
  {
    id: "u_nailhead_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "679b9cce4e4ed4b3b40ae5c5", count: 1, fallbackNameKo: "Nailhead 피규어" },
    ],
    outputs: [
      { itemId: "590c31c586f774245e3141b2", count: 1, fallbackNameKo: "못 상자 (Pack of nails)" },
    ],
    outputMode: "all",
  },
  {
    id: "u_count_bloodsucker_fig",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "679b9d4b3374fb14f40efe6d", count: 1, fallbackNameKo: "Count Bloodsucker 피규어" },
    ],
    outputs: [
      { itemId: "5b4335ba86f7744d2837a264", count: 1, fallbackNameKo: "의료용 채혈키트" },
    ],
    outputMode: "all",
  },
  {
    id: "u_monster_5_set",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "679b9d4b3374fb14f40efe6d", count: 1, fallbackNameKo: "Count Bloodsucker 피규어" },
      { itemId: "679b9cce4e4ed4b3b40ae5c5", count: 1, fallbackNameKo: "Nailhead 피규어" },
      { itemId: "679b9d43597ba2ed120c3d44", count: 1, fallbackNameKo: "Petya Crooker 피규어" },
      { itemId: "679b9d6390622daf9708da76", count: 1, fallbackNameKo: "Pointy guy 피규어" },
      { itemId: "679b9d55708cfcb2060b9ae3", count: 1, fallbackNameKo: "Xenoalien 피규어" },
    ],
    outputs: [
      { itemId: "67ea616a74f765cefd009fb7", count: 1, fallbackNameKo: "타길라 용접 마스크 \"ZABEY\" (레플리카)" },
    ],
    outputMode: "all",
  },
  {
    id: "u_duck_pate_x5",
    repeatable: false,
    category: "figurine",
    ...D_1H6M,
    inputs: [
      { itemId: "69774bb0a247161ff1068335", count: 5, fallbackNameKo: "Can of duck pate" },
    ],
    outputs: [
      { itemId: "697cddb414e932098005748d", count: 1, fallbackNameKo: "Duck 피규어" },
    ],
    outputMode: "all",
  },

  // --- Utility (9) ---
  {
    id: "u_tigzresq_splint",
    repeatable: false,
    category: "utility",
    ...D_1H6M,
    inputs: [
      { itemId: "6937ecf8628ee476240c07cb", count: 1, fallbackNameKo: "Tigzresq 부목" },
    ],
    outputs: [
      { itemId: "62a09cfe4f842e1bd12da3e4", count: 1, fallbackNameKo: "황금알 (Golden egg)" },
    ],
    outputMode: "all",
  },
  {
    id: "u_nut_sack_balaclava",
    repeatable: false,
    category: "utility",
    ...D_1H6M,
    inputs: [
      { itemId: "69398e94ca94fd2877039504", count: 1, fallbackNameKo: "Nut Sack balaclava" },
    ],
    outputs: [
      { itemId: "5c06c6a80db834001b735491", count: 1, fallbackNameKo: "SSh-68 강철 헬멧" },
      { itemId: "60a7acf20c5cb24b01346648", count: 1, fallbackNameKo: "BOSS 모자" },
      { itemId: "59e7708286f7742cbd762753", count: 2, fallbackNameKo: "우샨카 방한모" },
      { itemId: "60bf74184a63fc79b60c57f6", count: 1, fallbackNameKo: "봄버 비니" },
    ],
    outputMode: "all",
  },
  {
    id: "u_dundukk_glasses",
    repeatable: false,
    category: "utility",
    ...D_1H6M,
    inputs: [
      { itemId: "5aa2b986e5b5b00014028f4c", count: 1, fallbackNameKo: "Dundukk 스포츠 선글라스" },
    ],
    outputs: [
      { itemId: "62a091170b9d3c46de5b6cf2", count: 1, fallbackNameKo: "Axel 앵무새 피규어" },
    ],
    outputMode: "all",
  },
  {
    id: "u_relaxation_key",
    repeatable: false,
    category: "utility",
    ...D_1H6M,
    inputs: [
      { itemId: "6582dbf0b8d7830efc45016f", count: 1, fallbackNameKo: "휴게실 열쇠 (Relaxation room key)" },
    ],
    outputs: [
      { itemId: "5d1b376e86f774252519444e", count: 1, fallbackNameKo: "밀주 병 (Moonshine)" },
    ],
    outputMode: "all",
  },
  {
    id: "u_soap",
    repeatable: false,
    category: "utility",
    ...D_1H6M,
    inputs: [
      { itemId: "5c13cd2486f774072c757944", count: 1, fallbackNameKo: "비누 (Soap)" },
    ],
    outputs: [
      { itemId: "62a0a098de7ac8199358053b", count: 1, fallbackNameKo: "송곳 (Awl)" },
    ],
    outputMode: "all",
  },
  {
    id: "u_zarya_stun",
    repeatable: false,
    category: "utility",
    ...D_1H6M,
    inputs: [
      { itemId: "5a0c27731526d80618476ac4", count: 1, fallbackNameKo: "Zarya 기절 수류탄" },
    ],
    outputs: [
      { itemId: "5d1b392c86f77425243e98fe", count: 2, fallbackNameKo: "전구 (Light bulb)" },
    ],
    outputMode: "all",
  },
  {
    id: "u_water_bottle",
    repeatable: false,
    category: "utility",
    ...D_1H6M,
    inputs: [
      { itemId: "5448fee04bdc2dbc018b4567", count: 1, fallbackNameKo: "물병 (0.6L)" },
    ],
    outputs: [
      { itemId: "5e2af47786f7746d404f3aaa", count: 1, fallbackNameKo: "플리스 원단" },
    ],
    outputMode: "all",
  },
  {
    id: "u_augmentin",
    repeatable: false,
    category: "utility",
    ...D_1H6M,
    inputs: [
      { itemId: "590c695186f7741e566b64a2", count: 1, fallbackNameKo: "Augmentin 항생제" },
    ],
    outputs: [
      { itemId: "5fca138c2a7b221b2852a5c6", count: 1, fallbackNameKo: "xTG-12 해독제 주사기" },
    ],
    outputMode: "all",
  },
  {
    id: "u_wd40_400ml",
    repeatable: false,
    category: "utility",
    ...D_1H6M,
    inputs: [
      { itemId: "590c5c9f86f77477c91c36e7", count: 1, fallbackNameKo: "WD-40 (400ml)" },
    ],
    outputs: [
      { itemId: "590c5bbd86f774785762df04", count: 1, fallbackNameKo: "WD-40 (100ml)" },
    ],
    outputMode: "all",
  },

  // --- Seasonal (5) ---
  {
    id: "u_pumpkin_sweets",
    repeatable: false,
    category: "seasonal",
    ...D_1H6M,
    inputs: [
      { itemId: "634959225289190e5e773b3b", count: 1, fallbackNameKo: "사탕 호박 (Pumpkin with sweets)" },
    ],
    outputs: [
      { itemId: "59ef13ca86f77445fd0e2483", count: 1, fallbackNameKo: "잭-오-랜턴 호박 헬멧" },
    ],
    outputMode: "all",
  },
  {
    id: "u_ornament_red",
    repeatable: false,
    category: "seasonal",
    ...D_1H6M,
    inputs: [
      { itemId: "5df8a6a186f77412640e2e80", count: 1, fallbackNameKo: "트리 장식품 (빨강)" },
    ],
    outputs: [
      { itemId: "5df8a72c86f77412640e2e83", count: 1, fallbackNameKo: "트리 장식품 (은색)" },
    ],
    outputMode: "all",
  },
  {
    id: "u_ornament_silver",
    repeatable: false,
    category: "seasonal",
    ...D_1H6M,
    inputs: [
      { itemId: "5df8a72c86f77412640e2e83", count: 1, fallbackNameKo: "트리 장식품 (은색)" },
    ],
    outputs: [
      { itemId: "5df8a77486f77412672a1e3f", count: 1, fallbackNameKo: "트리 장식품 (보라)" },
    ],
    outputMode: "all",
  },
  {
    id: "u_ornament_violet",
    repeatable: false,
    category: "seasonal",
    ...D_1H6M,
    inputs: [
      { itemId: "5df8a77486f77412672a1e3f", count: 1, fallbackNameKo: "트리 장식품 (보라)" },
    ],
    outputs: [
      { itemId: "5df8a6a186f77412640e2e80", count: 1, fallbackNameKo: "트리 장식품 (빨강)" },
    ],
    outputMode: "all",
  },
  {
    id: "u_ornament_trio",
    repeatable: false,
    category: "seasonal",
    ...D_1H6M,
    inputs: [
      { itemId: "5df8a6a186f77412640e2e80", count: 1, fallbackNameKo: "트리 장식품 (빨강)" },
      { itemId: "5df8a72c86f77412640e2e83", count: 1, fallbackNameKo: "트리 장식품 (은색)" },
      { itemId: "5df8a77486f77412672a1e3f", count: 1, fallbackNameKo: "트리 장식품 (보라)" },
    ],
    outputs: [
      { itemId: "655c67ab0d37ca5135388f4b", count: 2, fallbackNameKo: "제드 마로스 피규어" },
    ],
    outputMode: "all",
  },

  // --- Repeatable (7) ---
  {
    id: "r_btc_left_to_right",
    repeatable: true,
    category: "repeatable",
    ...D_11M6S,
    inputs: [
      { itemId: "68f11adfcd0babab2c0fb003", count: 1, fallbackNameKo: "비트코인 왼쪽 반쪽" },
    ],
    outputs: [
      { itemId: "68f119c6121d878a2303eee3", count: 1, fallbackNameKo: "비트코인 오른쪽 반쪽" },
    ],
    outputMode: "all",
  },
  {
    id: "r_btc_right_to_left",
    repeatable: true,
    category: "repeatable",
    ...D_11M6S,
    inputs: [
      { itemId: "68f119c6121d878a2303eee3", count: 1, fallbackNameKo: "비트코인 오른쪽 반쪽" },
    ],
    outputs: [
      { itemId: "68f11adfcd0babab2c0fb003", count: 1, fallbackNameKo: "비트코인 왼쪽 반쪽" },
    ],
    outputMode: "all",
  },
  {
    id: "r_btc_halves_combine",
    repeatable: true,
    category: "repeatable",
    ...D_11M6S,
    inputs: [
      { itemId: "68f11adfcd0babab2c0fb003", count: 1, fallbackNameKo: "비트코인 왼쪽 반쪽" },
      { itemId: "68f119c6121d878a2303eee3", count: 1, fallbackNameKo: "비트코인 오른쪽 반쪽" },
    ],
    outputs: [
      { itemId: "59faff1d86f7746c51718c9c", count: 1, fallbackNameKo: "현물 비트코인" },
    ],
    outputMode: "all",
  },
  {
    id: "r_mazoni_dumbbell",
    repeatable: true,
    category: "repeatable",
    ...D_1H6M,
    inputs: [
      { itemId: "6937edb912d456a817083e82", count: 1, fallbackNameKo: "Mazoni golden dumbbell" },
    ],
    outputs: [
      { itemId: "6937edb912d456a817083e82", count: 1, fallbackNameKo: "Mazoni golden dumbbell" },
    ],
    outputMode: "all",
  },
  {
    id: "r_gamma_loui_peeton",
    repeatable: true,
    category: "repeatable",
    ...D_1H6M,
    inputs: [
      { itemId: "68f117b8121d878a2303eee0", count: 1, fallbackNameKo: "감마 컨테이너 (Loui Peeton)" },
    ],
    outputs: [
      { itemId: "68f117b8121d878a2303eee0", count: 1, fallbackNameKo: "감마 컨테이너 (Loui Peeton)" },
    ],
    outputMode: "all",
  },
  {
    id: "r_pmc_origins_fig",
    repeatable: true,
    category: "repeatable",
    ...D_1H6M,
    inputs: [
      { itemId: "6841b6b674a3c16f5e03d653", count: 1, fallbackNameKo: "PMC Origins 피규어" },
    ],
    outputs: [
      { itemId: "6841b6b674a3c16f5e03d653", count: 1, fallbackNameKo: "PMC Origins 피규어" },
    ],
    outputMode: "all",
  },
  {
    id: "r_ref_fig_x5",
    repeatable: true,
    category: "repeatable",
    ...D_11H6M,
    inputs: [
      { itemId: "68f26063b2b53abd200b9553", count: 5, fallbackNameKo: "Ref 피규어" },
    ],
    outputs: [],
    outputMode: "special",
    specialOutputTextKo: "아레나 배틀패스(S0/S1) · Customs 전술 맵 · Ref's Drop I 아이템 중 1종",
  },
];

function buildMultisetKey(counts: Map<string, number>): string {
  return Array.from(counts.entries())
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([id, cnt]) => `${id}:${cnt}`)
    .join("|");
}

const RECIPE_LOOKUP_BY_INPUT_KEY = new Map<string, CultistFixedRecipe>();
for (const recipe of CULTIST_FIXED_RECIPES) {
  const counts = new Map<string, number>();
  for (const inp of recipe.inputs) {
    counts.set(inp.itemId, (counts.get(inp.itemId) ?? 0) + inp.count);
  }
  RECIPE_LOOKUP_BY_INPUT_KEY.set(buildMultisetKey(counts), recipe);
}

/**
 * Matches a list of sacrificed item IDs against the 66 fixed recipes.
 * Requires an exact multiset match (same distinct item IDs and exact counts).
 */
export function matchFixedCultistRecipe(slotItemIds: string[]): CultistFixedRecipe | null {
  const counts = new Map<string, number>();
  let total = 0;
  for (const id of slotItemIds) {
    if (!id) continue;
    counts.set(id, (counts.get(id) ?? 0) + 1);
    total += 1;
  }
  if (total === 0) return null;
  return RECIPE_LOOKUP_BY_INPUT_KEY.get(buildMultisetKey(counts)) ?? null;
}

export interface EvaluatedCultistRecipeItem {
  ref: CultistRecipeItemRef;
  item: FleaMarketItem | null;
  nameKo: string;
  unitValueRUB: number;
  totalValueRUB: number;
}

export interface EvaluatedCultistFixedRecipe {
  recipe: CultistFixedRecipe;
  isUsed: boolean;
  inputs: EvaluatedCultistRecipeItem[];
  outputs: EvaluatedCultistRecipeItem[];
  inputCost: number;
  inputMissingPrice: boolean;
  outputValue: number | null;
  outputMissingPrice: boolean;
  isEstimatedOutput: boolean;
  netProfit: number | null;
}

function getUnitNetSellValue(
  item: FleaMarketItem | undefined,
  snapshot: FleaMarketSnapshot,
  hasIntelCenterLv3: boolean,
  basis: "lastLow" | "avg24h",
): number {
  if (!item) return 0;
  const unitFlea = !item.isNoFlea
    ? basis === "avg24h"
      ? item.avg24hPrice || item.lastLowPrice || 0
      : item.lastLowPrice || item.avg24hPrice || 0
    : 0;
  const fee =
    unitFlea > 0
      ? calculateFleaFee(
          item.basePrice,
          unitFlea,
          snapshot.sellOfferFeeRate,
          snapshot.sellRequirementFeeRate,
          hasIntelCenterLv3,
        )
      : 0;
  const fleaNet = unitFlea > 0 ? Math.max(0, unitFlea - fee) : 0;
  const traderSell = item.bestTraderOffer?.priceRUB ?? 0;
  return Math.max(fleaNet, traderSell);
}

export function evaluateFixedCultistRecipes(params: {
  snapshot: FleaMarketSnapshot;
  hasIntelCenterLv3: boolean;
  maxTraderLevel: number;
  includeFlea: boolean;
  basis: "lastLow" | "avg24h";
  usedRecipeIds: ReadonlySet<string>;
}): EvaluatedCultistFixedRecipe[] {
  const {
    snapshot,
    hasIntelCenterLv3,
    maxTraderLevel,
    includeFlea,
    basis,
    usedRecipeIds,
  } = params;

  return CULTIST_FIXED_RECIPES.map((recipe) => {
    let inputCost = 0;
    let inputMissingPrice = false;
    const inputs: EvaluatedCultistRecipeItem[] = recipe.inputs.map((ref) => {
      const item = snapshot.itemsById[ref.itemId] ?? null;
      const buyOpt = getBestBuyOption(item ?? undefined, {
        maxTraderLevel,
        includeFlea,
        basis,
      });
      if (buyOpt.priceRUB <= 0) inputMissingPrice = true;
      const total = buyOpt.priceRUB * ref.count;
      inputCost += total;
      return {
        ref,
        item,
        nameKo: item?.shortNameKo || item?.nameKo || ref.fallbackNameKo,
        unitValueRUB: buyOpt.priceRUB,
        totalValueRUB: total,
      };
    });

    const outputs: EvaluatedCultistRecipeItem[] = recipe.outputs.map((ref) => {
      const item = snapshot.itemsById[ref.itemId] ?? null;
      const unitSell = getUnitNetSellValue(
        item ?? undefined,
        snapshot,
        hasIntelCenterLv3,
        basis,
      );
      return {
        ref,
        item,
        nameKo: item?.shortNameKo || item?.nameKo || ref.fallbackNameKo,
        unitValueRUB: unitSell,
        totalValueRUB: unitSell * ref.count,
      };
    });

    let outputValue: number | null = null;
    let outputMissingPrice = false;
    let isEstimatedOutput = false;

    if (recipe.outputMode === "special") {
      outputValue = null;
      outputMissingPrice = true;
    } else if (recipe.outputMode === "all") {
      let sum = 0;
      for (const o of outputs) {
        if (o.unitValueRUB <= 0) outputMissingPrice = true;
        sum += o.totalValueRUB;
      }
      outputValue = outputMissingPrice ? null : sum;
    } else if (recipe.outputMode === "oneOf") {
      isEstimatedOutput = true;
      const valid = outputs.filter((o) => o.unitValueRUB > 0);
      if (valid.length === 0) {
        outputMissingPrice = true;
        outputValue = null;
      } else {
        outputValue = Math.round(
          valid.reduce((s, o) => s + o.unitValueRUB, 0) / valid.length,
        );
      }
    } else if (recipe.outputMode === "pool") {
      isEstimatedOutput = true;
      const valid = outputs.filter((o) => o.unitValueRUB > 0);
      const countMult = recipe.outputPoolTotalCount ?? 1;
      if (valid.length === 0) {
        outputMissingPrice = true;
        outputValue = null;
      } else {
        const avgUnit = valid.reduce((s, o) => s + o.unitValueRUB, 0) / valid.length;
        outputValue = Math.round(avgUnit * countMult);
      }
    }

    const netProfit =
      !inputMissingPrice && outputValue !== null && !outputMissingPrice
        ? outputValue - inputCost
        : null;

    return {
      recipe,
      isUsed: !recipe.repeatable && usedRecipeIds.has(recipe.id),
      inputs,
      outputs,
      inputCost,
      inputMissingPrice,
      outputValue,
      outputMissingPrice,
      isEstimatedOutput,
      netProfit,
    };
  });
}
