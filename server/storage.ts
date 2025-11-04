import {
  products,
  orders,
  orderItems,
  stockMovements,
  returns,
  returnItems,
  discountCodes,
  type Product,
  type InsertProduct,
  type Order,
  type InsertOrder,
  type OrderItem,
  type InsertOrderItem,
  type OrderWithItems,
  type StockMovement,
  type InsertStockMovement,
  type Return,
  type InsertReturn,
  type ReturnItem,
  type InsertReturnItem,
  type ReturnWithItems,
  type DiscountCode,
  type InsertDiscountCode,
} from "@shared/schema";
import { randomUUID } from "crypto";
import { sql, eq } from "drizzle-orm";
import { db } from "./db";


export interface IStorage {
  // Products
  getProducts(): Promise<Product[]>;
  getProduct(id: string): Promise<Product | undefined>;
  getProductBySKU(sku: string): Promise<Product | undefined>;
  createProduct(product: InsertProduct): Promise<Product>;
  updateProduct(id: string, product: InsertProduct): Promise<Product | undefined>;
  deleteProduct(id: string): Promise<boolean>;

  // Orders
  getOrders(): Promise<OrderWithItems[]>;
  getOrder(id: string): Promise<OrderWithItems | undefined>;
  getOrdersByCustomerEmail(email: string): Promise<OrderWithItems[]>;
  createOrder(order: InsertOrder, items: InsertOrderItem[]): Promise<OrderWithItems>;
  updateOrder(id: string, order: InsertOrder): Promise<Order | undefined>;
  deleteOrder(id: string): Promise<boolean>;

  // Order Items
  getOrderItems(orderId: string): Promise<OrderItem[]>;

  // Stock Movements
  getStockMovements(productId?: string): Promise<StockMovement[]>;
  createStockMovement(movement: InsertStockMovement): Promise<StockMovement>;
  getLowStockProducts(threshold?: number): Promise<Product[]>;

  // Returns
  getReturns(): Promise<ReturnWithItems[]>;
  getReturn(id: string): Promise<ReturnWithItems | null>;
  createReturn(data: InsertReturn, items: InsertReturnItem[]): Promise<ReturnWithItems>;
  updateReturn(id: string, data: Partial<InsertReturn>): Promise<Return | null>;

  // Discount Codes
  getDiscountCodes(customerEmail?: string): Promise<DiscountCode[]>;
  getDiscountCode(code: string): Promise<DiscountCode | null>;
  createDiscountCode(data: InsertDiscountCode): Promise<DiscountCode>;
  useDiscountCode(code: string, amountUsed: string): Promise<{ updated: DiscountCode | null; wasDeleted: boolean; wasFound: boolean; error?: string }>;
  deleteDiscountCode(id: string): Promise<boolean>;
}

export class DatabaseStorage implements IStorage {
  // Products
  async getProducts(): Promise<Product[]> {
    return await db.select().from(products);
  }

  async getProduct(id: string): Promise<Product | undefined> {
    const result = await db.select().from(products).where(eq(products.id, id));
    return result[0];
  }

  async getProductBySKU(sku: string): Promise<Product | undefined> {
    const result = await db.select().from(products).where(eq(products.sku, sku));
    return result[0];
  }

  async createProduct(insertProduct: InsertProduct): Promise<Product> {
    const id = randomUUID();
    const result = await db.insert(products).values({
      ...insertProduct,
      id,
    }).returning();
    return result[0];
  }

  async updateProduct(id: string, insertProduct: InsertProduct): Promise<Product | undefined> {
    const result = await db.update(products)
      .set(insertProduct)
      .where(eq(products.id, id))
      .returning();
    return result[0];
  }

  async deleteProduct(id: string): Promise<boolean> {
    const result = await db.delete(products).where(eq(products.id, id)).returning();
    return result.length > 0;
  }

  // Orders
  async getOrders(): Promise<OrderWithItems[]> {
    const allOrders = await db.select().from(orders);
    return await Promise.all(
      allOrders.map(async (order) => {
        const items = await this.getOrderItems(order.id);
        return { ...order, items };
      })
    );
  }

  async getOrder(id: string): Promise<OrderWithItems | undefined> {
    const result = await db.select().from(orders).where(eq(orders.id, id));
    if (result.length === 0) return undefined;

    const items = await this.getOrderItems(id);
    return { ...result[0], items };
  }

  async getOrdersByCustomerEmail(email: string): Promise<OrderWithItems[]> {
    const result = await db.select().from(orders).where(eq(orders.customerEmail, email));
    return await Promise.all(
      result.map(async (order) => {
        const items = await this.getOrderItems(order.id);
        return { ...order, items };
      })
    );
  }

  async createOrder(insertOrder: InsertOrder, insertItems: InsertOrderItem[]): Promise<OrderWithItems> {
    const id = randomUUID();
    const orderNumber = `ORD-${Date.now()}-${Math.floor(Math.random() * 1000).toString().padStart(3, "0")}`;

    const [order] = await db.insert(orders).values({
      ...insertOrder,
      id,
      orderNumber,
    }).returning();

    const items: OrderItem[] = [];
    for (const item of insertItems) {
      const itemId = randomUUID();
      const [orderItem] = await db.insert(orderItems).values({
        ...item,
        id: itemId,
        orderId: id,
      }).returning();
      items.push(orderItem);
    }

    return { ...order, items };
  }

  async updateOrder(id: string, insertOrder: InsertOrder): Promise<Order | undefined> {
    const result = await db.update(orders)
      .set(insertOrder)
      .where(eq(orders.id, id))
      .returning();
    return result[0];
  }

  async deleteOrder(id: string): Promise<boolean> {
    await db.delete(orderItems).where(eq(orderItems.orderId, id));
    const result = await db.delete(orders).where(eq(orders.id, id)).returning();
    return result.length > 0;
  }

  // Order Items
  async getOrderItems(orderId: string): Promise<OrderItem[]> {
    return await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
  }

  // Stock Movements
  async getStockMovements(productId?: string): Promise<StockMovement[]> {
    if (productId) {
      return await db.select().from(stockMovements).where(eq(stockMovements.productId, productId));
    }
    return await db.select().from(stockMovements);
  }

  async createStockMovement(insertMovement: InsertStockMovement): Promise<StockMovement> {
    const id = randomUUID();
    const [movement] = await db.insert(stockMovements).values({
      ...insertMovement,
      id,
    }).returning();

    const product = await this.getProduct(insertMovement.productId);
    if (product) {
      let newQuantity = product.stockQuantity;
      if (insertMovement.type === "in") {
        newQuantity += insertMovement.quantity;
      } else if (insertMovement.type === "out") {
        newQuantity -= insertMovement.quantity;
      } else if (insertMovement.type === "adjustment") {
        newQuantity = insertMovement.quantity;
      }

      await this.updateProduct(insertMovement.productId, {
        ...product,
        stockQuantity: Math.max(0, newQuantity),
      });
    }

    return movement;
  }

  async getLowStockProducts(threshold: number = 10): Promise<Product[]> {
    return await db.select().from(products).where(sql`${products.stockQuantity} < ${threshold} AND ${products.stockQuantity} > 0`);
  }

  // Returns
  async getReturns(): Promise<ReturnWithItems[]> {
    const allReturns = await db.select().from(returns);
    return await Promise.all(
      allReturns.map(async (ret) => {
        const items = await db.select().from(returnItems).where(eq(returnItems.returnId, ret.id));
        return { ...ret, items };
      })
    );
  }

  async getReturn(id: string): Promise<ReturnWithItems | null> {
    const result = await db.select().from(returns).where(eq(returns.id, id));
    if (result.length === 0) return null;

    const items = await db.select().from(returnItems).where(eq(returnItems.returnId, id));
    return { ...result[0], items };
  }

  async createReturn(data: InsertReturn, items: InsertReturnItem[]): Promise<ReturnWithItems> {
    const returnId = randomUUID();
    const returnNumber = `RET-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;

    const [newReturn] = await db.insert(returns).values({
      id: returnId,
      returnNumber,
      ...data,
    }).returning();

    const createdItems: ReturnItem[] = [];
    for (const item of items) {
      const itemId = randomUUID();
      const [returnItem] = await db.insert(returnItems).values({
        id: itemId,
        returnId,
        ...item,
      }).returning();
      createdItems.push(returnItem);

      const product = await this.getProduct(item.productId);
      if (product) {
        await this.updateProduct(item.productId, {
          ...product,
          stockQuantity: product.stockQuantity + item.quantity,
        });
      }

      await this.createStockMovement({
        productId: item.productId,
        productName: item.productName,
        sku: item.sku,
        type: 'in',
        quantity: item.quantity,
        reason: 'return',
        notes: `Return ${returnNumber}`,
      });
    }

    return { ...newReturn, items: createdItems };
  }

  async updateReturn(id: string, data: Partial<InsertReturn>): Promise<Return | null> {
    const result = await db.update(returns)
      .set(data)
      .where(eq(returns.id, id))
      .returning();
    return result[0] || null;
  }

  // Discount codes
  async getDiscountCodes(customerEmail?: string): Promise<DiscountCode[]> {
    if (customerEmail) {
      return await db.select().from(discountCodes).where(eq(discountCodes.customerEmail, customerEmail));
    }
    return await db.select().from(discountCodes);
  }

  async getDiscountCode(code: string): Promise<DiscountCode | null> {
    const result = await db.select().from(discountCodes).where(eq(discountCodes.code, code));
    return result[0] || null;
  }

  async createDiscountCode(data: InsertDiscountCode): Promise<DiscountCode> {
    const id = randomUUID();

    // Ensure amount is properly formatted
    const amount = typeof data.amount === 'string' ? data.amount : String(data.amount);

    const [discountCode] = await db.insert(discountCodes).values({
      ...data,
      id,
      amount,
      isUsed: false,
      usedAt: null,
    }).returning();

    console.log('Database: Created discount code', { id: discountCode.id, code: discountCode.code, amount: discountCode.amount });
    return discountCode;
  }

  async useDiscountCode(code: string, amountUsed: string): Promise<{ updated: DiscountCode | null; wasDeleted: boolean; wasFound: boolean; error?: string }> {
    const discountCode = await this.getDiscountCode(code);
    if (!discountCode) {
      console.log('Database: Discount code not found:', code);
      return { updated: null, wasDeleted: false, wasFound: false };
    }

    const currentAmount = parseFloat(discountCode.amount);
    const usedAmount = parseFloat(amountUsed);

    console.log('Database: Using discount code', { code, currentAmount, usedAmount });

    if (isNaN(usedAmount) || usedAmount <= 0) {
      return { 
        updated: null, 
        wasDeleted: false, 
        wasFound: true, 
        error: "Amount used must be a positive number" 
      };
    }

    if (usedAmount > currentAmount) {
      return { 
        updated: null, 
        wasDeleted: false, 
        wasFound: true, 
        error: `Amount used ($${usedAmount.toFixed(2)}) exceeds available credit ($${currentAmount.toFixed(2)})` 
      };
    }

    const remainingAmount = currentAmount - usedAmount;

    if (remainingAmount <= 0.01) { // Account for floating point precision
      await db.delete(discountCodes).where(eq(discountCodes.id, discountCode.id));
      console.log('Database: Discount code fully used and deleted:', code);
      return { updated: null, wasDeleted: true, wasFound: true };
    }

    const [updated] = await db.update(discountCodes)
      .set({ amount: remainingAmount.toFixed(2) })
      .where(eq(discountCodes.id, discountCode.id))
      .returning();
    console.log('Database: Discount code updated with remaining amount:', remainingAmount.toFixed(2));
    return { updated, wasDeleted: false, wasFound: true };
  }

  async deleteDiscountCode(id: string): Promise<boolean> {
    const result = await db.delete(discountCodes).where(eq(discountCodes.id, id)).returning();
    return result.length > 0;
  }
}

// Always use DatabaseStorage - requires DATABASE_URL environment variable to be set
if (!process.env.DATABASE_URL) {
  console.warn('WARNING: DATABASE_URL is not set. Database operations will fail.');
  console.warn('Please set DATABASE_URL in the Secrets tool to use a PostgreSQL database.');
}

export const storage = new DatabaseStorage();