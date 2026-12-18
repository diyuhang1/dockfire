import {
  KILL_REWARD,
  LOSS_REWARDS,
  MAX_MONEY,
  ROUND_WIN_REWARD,
  START_MONEY,
} from './config';
import { clamp } from './math';
import type { WeaponId } from './types';

export type BuyItemId = 'pistol' | 'rifle' | 'smg' | 'armor' | 'armor_helmet';
export type PurchaseReason = 'ok' | 'insufficient' | 'owned' | 'invalid';
export type BuyItemStatusKind = 'buy' | 'owned' | 'equipped' | 'free' | 'insufficient';

export interface BuyItem {
  id: BuyItemId;
  name: string;
  description: string;
  price: number;
  hotkey: number;
  kind: 'weapon' | 'armor';
  weaponId?: WeaponId;
}

export interface Loadout {
  primary: 'rifle' | 'smg' | null;
  armor: number;
  helmet: boolean;
}

export interface EconomyState {
  money: number;
  lossStreak: number;
  loadout: Loadout;
}

export interface PurchaseResult {
  ok: boolean;
  reason: PurchaseReason;
  item: BuyItem | null;
  spent: number;
}

export interface BuyItemStatus {
  item: BuyItem;
  owned: boolean;
  affordable: boolean;
  purchasable: boolean;
  status: BuyItemStatusKind;
  priceLabel: string;
}

export const BUY_ITEMS: readonly BuyItem[] = [
  {
    id: 'pistol',
    name: 'P9 SIDEARM',
    description: 'Default sidearm · always available',
    price: 0,
    hotkey: 1,
    kind: 'weapon',
    weaponId: 'pistol',
  },
  {
    id: 'rifle',
    name: 'R7 CARBINE',
    description: 'Automatic rifle · high damage · 3.2x headshot',
    price: 2700,
    hotkey: 2,
    kind: 'weapon',
    weaponId: 'rifle',
  },
  {
    id: 'smg',
    name: 'VX9 SMG',
    description: 'Fast fire · cheap · accurate while moving',
    price: 1500,
    hotkey: 3,
    kind: 'weapon',
    weaponId: 'smg',
  },
  {
    id: 'armor',
    name: 'ARMOR',
    description: 'Absorbs 50% of incoming damage',
    price: 650,
    hotkey: 4,
    kind: 'armor',
  },
  {
    id: 'armor_helmet',
    name: 'ARMOR + HELMET',
    description: '50% damage absorption · blocks one-shot headshots',
    price: 1000,
    hotkey: 5,
    kind: 'armor',
  },
];

export function createDefaultLoadout(): Loadout {
  return { primary: null, armor: 0, helmet: false };
}

export function cloneLoadout(loadout: Loadout): Loadout {
  return {
    primary: loadout.primary,
    armor: clamp(loadout.armor, 0, 100),
    helmet: loadout.helmet,
  };
}

export function createInitialEconomy(): EconomyState {
  return {
    money: START_MONEY,
    lossStreak: 0,
    loadout: createDefaultLoadout(),
  };
}

export function addMoney(state: EconomyState, amount: number): number {
  state.money = clamp(state.money + amount, 0, MAX_MONEY);
  return state.money;
}

export function addKillReward(state: EconomyState): number {
  return addMoney(state, KILL_REWARD);
}

export function applyRoundEconomy(state: EconomyState, won: boolean): number {
  if (won) {
    state.lossStreak = 0;
    return addMoney(state, ROUND_WIN_REWARD);
  }
  const lossIndex = Math.min(state.lossStreak, LOSS_REWARDS.length - 1);
  const reward = LOSS_REWARDS[lossIndex];
  state.lossStreak = Math.min(state.lossStreak + 1, LOSS_REWARDS.length - 1);
  return addMoney(state, reward);
}

export function settleLoadout(state: EconomyState, survivedLoadout: Loadout | null): void {
  state.loadout = survivedLoadout ? cloneLoadout(survivedLoadout) : createDefaultLoadout();
}

export function getBuyItemStatus(
  state: EconomyState,
  item: BuyItem,
  activeWeapon?: WeaponId,
): BuyItemStatus {
  const affordable = state.money >= item.price;

  if (item.id === 'pistol') {
    const equipped = activeWeapon === 'pistol';
    return {
      item,
      owned: true,
      affordable: true,
      purchasable: !equipped,
      status: equipped ? 'equipped' : 'free',
      priceLabel: equipped ? 'EQUIPPED' : 'FREE',
    };
  }

  if (item.id === 'rifle' || item.id === 'smg') {
    const owned = state.loadout.primary === item.weaponId;
    if (owned) {
      return {
        item,
        owned: true,
        affordable,
        purchasable: false,
        status: 'owned',
        priceLabel: 'OWNED',
      };
    }
    return {
      item,
      owned: false,
      affordable,
      purchasable: affordable,
      status: affordable ? 'buy' : 'insufficient',
      priceLabel: `$${item.price}`,
    };
  }

  if (item.id === 'armor') {
    const equipped = state.loadout.armor >= 100;
    return {
      item,
      owned: equipped,
      affordable,
      purchasable: !equipped && affordable,
      status: equipped ? 'equipped' : affordable ? 'buy' : 'insufficient',
      priceLabel: equipped ? 'EQUIPPED' : `$${item.price}`,
    };
  }

  const equipped = state.loadout.armor >= 100 && state.loadout.helmet;
  return {
    item,
    owned: equipped,
    affordable,
    purchasable: !equipped && affordable,
    status: equipped ? 'equipped' : affordable ? 'buy' : 'insufficient',
    priceLabel: equipped ? 'EQUIPPED' : `$${item.price}`,
  };
}

export function buyItem(
  state: EconomyState,
  itemId: BuyItemId,
  activeWeapon?: WeaponId,
): PurchaseResult {
  const item = BUY_ITEMS.find((candidate) => candidate.id === itemId) ?? null;
  if (!item) return { ok: false, reason: 'invalid', item: null, spent: 0 };

  const itemStatus = getBuyItemStatus(state, item, activeWeapon);
  if (!itemStatus.purchasable) {
    return {
      ok: false,
      reason: itemStatus.owned ? 'owned' : 'insufficient',
      item,
      spent: 0,
    };
  }

  if (item.price > state.money) {
    return { ok: false, reason: 'insufficient', item, spent: 0 };
  }

  if (item.id !== 'pistol') {
    state.money = clamp(state.money - item.price, 0, MAX_MONEY);
  }

  if (item.id === 'rifle' || item.id === 'smg') {
    state.loadout.primary = item.weaponId as 'rifle' | 'smg';
  } else if (item.id === 'armor') {
    state.loadout.armor = 100;
  } else if (item.id === 'armor_helmet') {
    state.loadout.armor = 100;
    state.loadout.helmet = true;
  }

  return { ok: true, reason: 'ok', item, spent: item.price };
}

export function formatMoney(amount: number): string {
  return `$${Math.max(0, Math.round(amount)).toLocaleString('en-US')}`;
}
