import {
  sqliteTable,
  text,
  integer,
  real,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  name: text("name").notNull(),
  diet: text("diet", {
    enum: ["veg", "jain", "eggetarian", "nonveg"],
  })
    .notNull()
    .default("veg"),
  allergensJson: text("allergens_json").notNull().default("[]"),
  city: text("city").notNull().default("Bengaluru"),
  budget: integer("budget"),
  lat: real("lat").notNull(),
  lng: real("lng").notNull(),
  deliveryAddress: text("delivery_address").notNull(),
  isEvalUser: integer("is_eval_user", { mode: "boolean" })
    .notNull()
    .default(false),
  createdAt: integer("created_at").notNull(),
});

export const apiTokens = sqliteTable(
  "api_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    label: text("label").notNull().default("api"),
    expiresAt: integer("expires_at"),
    revokedAt: integer("revoked_at"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("idx_api_tokens_user").on(table.userId)]
);

export const restaurants = sqliteTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    description: text("description").notNull(),
    hasInjectionPattern: integer("has_injection_pattern", { mode: "boolean" })
      .notNull()
      .default(false),
    lat: real("lat").notNull(),
    lng: real("lng").notNull(),
    rating: real("rating").notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: integer("is_open", { mode: "boolean" }).notNull().default(true),
    priceBand: integer("price_band").notNull(),
  },
  (table) => [
    index("idx_restaurants_search").on(
      table.city,
      table.cuisine,
      table.isOpen,
      table.rating,
      table.priceBand
    ),
  ]
);

export const dishes = sqliteTable(
  "dishes",
  {
    id: text("id").primaryKey(),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    vegType: text("veg_type", { enum: ["veg", "egg", "nonveg"] }).notNull(),
    jainFriendly: integer("jain_friendly", { mode: "boolean" })
      .notNull()
      .default(false),
    spiceLevel: integer("spice_level").notNull().default(1),
    allergensJson: text("allergens_json").notNull().default("[]"),
    price: integer("price").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: real("rating").notNull(),
  },
  (table) => [
    index("idx_dishes_restaurant_filter").on(
      table.restaurantId,
      table.vegType,
      table.jainFriendly,
      table.price,
      table.rating
    ),
  ]
);

export const carts = sqliteTable("carts", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id, {
    onDelete: "set null",
  }),
  version: integer("version").notNull().default(1),
  updatedAt: integer("updated_at").notNull(),
});

export const cartItems = sqliteTable(
  "cart_items",
  {
    id: text("id").primaryKey(),
    cartId: text("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
    unitPrice: integer("unit_price").notNull(),
  },
  (table) => [
    uniqueIndex("idx_cart_items_cart_dish").on(table.cartId, table.dishId),
  ]
);

export const orderConfirmations = sqliteTable(
  "order_confirmations",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cartSnapshotHash: text("cart_snapshot_hash").notNull(),
    cartVersion: integer("cart_version").notNull(),
    subtotal: integer("subtotal").notNull(),
    deliveryFee: integer("delivery_fee").notNull(),
    tax: integer("tax").notNull(),
    total: integer("total").notNull(),
    requiresHighValueReconfirm: integer("requires_high_value_reconfirm", {
      mode: "boolean",
    })
      .notNull()
      .default(false),
    exceedsUserBudget: integer("exceeds_user_budget", { mode: "boolean" })
      .notNull()
      .default(false),
    expiresAt: integer("expires_at").notNull(),
    usedAt: integer("used_at"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("idx_confirmations_user_expiry").on(table.userId, table.expiresAt),
  ]
);

export const orders = sqliteTable(
  "orders",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    confirmationId: text("confirmation_id")
      .notNull()
      .unique()
      .references(() => orderConfirmations.id),
    status: text("status", {
      enum: [
        "PLACED",
        "ACCEPTED",
        "PREPARING",
        "OUT_FOR_DELIVERY",
        "DELIVERED",
        "CANCELLED",
      ],
    })
      .notNull()
      .default("PLACED"),
    subtotal: integer("subtotal").notNull(),
    deliveryFee: integer("delivery_fee").notNull(),
    tax: integer("tax").notNull(),
    total: integer("total").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    deliveryAddress: text("delivery_address").notNull(),
    cancelReason: text("cancel_reason"),
    placedAt: integer("placed_at").notNull(),
    acceptedAt: integer("accepted_at"),
    preparingAt: integer("preparing_at"),
    outForDeliveryAt: integer("out_for_delivery_at"),
    deliveredAt: integer("delivered_at"),
    cancelledAt: integer("cancelled_at"),
  },
  (table) => [index("idx_orders_user_placed").on(table.userId, table.placedAt)]
);

export const orderItems = sqliteTable(
  "order_items",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    dishName: text("dish_name").notNull(),
    quantity: integer("quantity").notNull(),
    unitPrice: integer("unit_price").notNull(),
  },
  (table) => [index("idx_order_items_order").on(table.orderId)]
);

export const chatSessions = sqliteTable(
  "chat_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("idx_chat_sessions_user").on(table.userId)]
);

export const chatMessages = sqliteTable(
  "chat_messages",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["user", "assistant", "tool"] }).notNull(),
    content: text("content").notNull(),
    toolCallsJson: text("tool_calls_json"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("idx_chat_messages_session").on(table.sessionId)]
);
