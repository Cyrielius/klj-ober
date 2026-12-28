/** Bestelstatus: de ober verstuurt (pending); de keuken of de ober rondt af (completed); of de bestelling wordt geannuleerd (cancelled). */
export type OrderStatus = 'pending' | 'completed' | 'cancelled';
export type ProductAvailability = 'available' | 'unavailable' | 'hidden';
export type Station = 'drink' | 'food';
export type SoundType = 'beep' | 'chime' | 'ding' | 'alert' | 'custom';

export interface Session {
  id: string;
  code: string;
  event_name: string;
  vakje_value: number;
  next_order_num: number;
  timer_yellow: number;
  timer_orange: number;
  timer_red: number;
  timer_critical: number;
  sound_type: SoundType;
  sound_url?: string | null;
  /** Apart geluid voor timers in de eten-keuken (leeg = standaard 'alert'). */
  timer_sound_type?: SoundType | null;
  timer_sound_url?: string | null;
  /** Eigen geluid voor nieuwe bestellingen in de eten-keuken (leeg = standaard 'chime'). */
  food_sound_type?: SoundType | null;
  food_sound_url?: string | null;
  logo_url?: string | null;
  meedoen_confirmation?: boolean;
  /** Gezet = evenement afgesloten (geen nieuwe bestellingen). */
  closed_at?: string | null;
  created_at: string;
}

export interface Product {
  id: string;
  session_id: string;
  name: string;
  price: number;
  emoji: string;
  category: string;
  available: boolean;
  availability: ProductAvailability;
  sort_order: number;
  photo_url?: string | null;
  vakjes_override?: number | null;
  /** Inkoopprijs per stuk (enkel zichtbaar voor de host in de statistieken). */
  cost_price?: number | null;
  /** Welke keuken maakt dit: drank of eten. */
  station?: Station;
  /** Bereidingstijd in seconden voor de timer in de eten-keuken. */
  prep_seconds?: number | null;
  created_at: string;
}

export interface TableConfig {
  id: string;
  session_id: string;
  name: string;
  sort_order: number;
  created_at: string;
}

export interface OrderItem {
  product_id: string;
  name: string;
  price: number;
  emoji: string;
  qty: number;
  note?: string;
  vakjes_override?: number | null;
  is_box?: boolean;
  box_items?: { name: string; qty: number; emoji: string; station?: Station; product_id?: string; price?: number; cost?: number | null; prep_seconds?: number | null }[];
  assigned_to?: string | null;
  /** Inkoopprijs per stuk op het moment van bestellen. */
  cost?: number | null;
  station?: Station;
  prep_seconds?: number | null;
  /** Timer (eten-keuken): eindtijdstip en of hij afgehandeld is. */
  timer_ends_at?: string | null;
  timer_done?: boolean;
  /** Kopie zonder prijs, zodat de andere keuken ziet wat er uit een gemengde box moet komen. */
  info_only?: boolean;
  /** Onderdeel van een box: de box wordt in de keuken als losse producten getoond (met de box-korting verwerkt in de prijs). */
  from_box?: string;
  from_box_qty?: number;
  from_box_emoji?: string;
}

export interface Order {
  id: string;
  session_id: string;
  num: number;
  table_name: string;
  waiter: string;
  items: OrderItem[];
  total: number;
  vakjes: number;
  note?: string | null;
  status: OrderStatus;
  /** Welke keuken dit deel maakt. */
  station?: Station;
  /** Deelt dezelfde waarde met het andere deel (drank/eten) van dezelfde bestelling. */
  group_id?: string | null;
  cancel_reason?: string | null;
  completed_at?: string | null;
  picked_up_at?: string | null;
  made_at?: string | null;
  kitchen_claimed_by?: string | null;
  kitchen_claimed_session_id?: string | null;
  kitchen_claimed_at?: string | null;
  kitchen_joined_by?: string[] | null;
  join_request_by?: string | null;
  join_request_session_id?: string | null;
  join_request_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrderEvent {
  id: string;
  order_id: string;
  session_id: string;
  event_type: string;
  waiter?: string | null;
  detail?: string | null;
  created_at: string;
}

export interface KitchenSession {
  id: string;
  session_id: string;
  worker_session_id: string;
  name: string;
  current_order_id: string | null;
  last_heartbeat_at: string;
  created_at: string;
  is_working?: boolean;
}

export interface Box {
  id: string;
  session_id: string;
  name: string;
  sort_order: number;
  created_at: string;
  discount: number;
  box_items?: BoxItem[];
}

export interface BoxItem {
  id: string;
  box_id: string;
  product_id: string;
  quantity: number;
  product?: Product;
}

export interface Worker {
  id: string;
  name: string;
  is_working: boolean;
}

export interface KitchenWorker {
  id: string;
  session_id: string;
  name: string;
  /** Werkt in de drank-keuken (zoals voorheen). */
  is_working: boolean;
  /** Werkt in de eten-keuken. */
  is_working_food?: boolean;
  created_at: string;
}
