const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();

const Order = require('../models/Order');
const { ORDER_STATUSES } = require('../models/Order');
const Product = require('../models/Product');

function isValidObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id);
}

function isValidPositiveQuantity(qty) {
  return typeof qty === 'number' && !Number.isNaN(qty) && Number.isInteger(qty) && qty > 0;
}

function isTransactionNotSupportedError(err) {
  const msg = (err && err.message) || '';
  return (
    msg.includes('Transaction numbers are only allowed on a replica set member or mongos') ||
    msg.includes('Transactions are not supported') ||
    err.codeName === 'IllegalOperation'
  );
}

async function placeOrderWithoutTransaction(cleanUserName, requestedProducts) {
  const decrementedItems = [];
  const orderProducts = [];
  let computedTotal = 0;

  try {
    for (const item of requestedProducts) {
      const existingProduct = await Product.findById(item.productId);
      if (!existingProduct) {
        const notFoundErr = new Error(`Product not found for ID: ${item.productId}`);
        notFoundErr.statusCode = 404;
        throw notFoundErr;
      }

      if (existingProduct.stock <= 0) {
        const stockErr = new Error(`Product "${existingProduct.productName}" is out of stock`);
        stockErr.statusCode = 400;
        throw stockErr;
      }

      if (item.quantity > existingProduct.stock) {
        const stockErr = new Error(
          `Requested quantity (${item.quantity}) exceeds available stock (${existingProduct.stock}) for "${existingProduct.productName}"`
        );
        stockErr.statusCode = 400;
        throw stockErr;
      }

      const updatedProduct = await Product.findOneAndUpdate(
        { _id: existingProduct._id, stock: { $gte: item.quantity } },
        { $inc: { stock: -item.quantity } },
        { new: true }
      );

      if (!updatedProduct) {
        const stockErr = new Error(
          `Insufficient stock for "${existingProduct.productName}" while placing order`
        );
        stockErr.statusCode = 400;
        throw stockErr;
      }

      decrementedItems.push({ productId: updatedProduct._id, quantity: item.quantity });

      const unitPrice = existingProduct.price;
      computedTotal += unitPrice * item.quantity;

      orderProducts.push({
        productId: updatedProduct._id,
        quantity: item.quantity,
        price: unitPrice
      });
    }

    const order = new Order({
      userName: cleanUserName,
      products: orderProducts,
      totalAmount: computedTotal,
      orderStatus: 'Pending'
    });

    const savedOrder = await order.save();
    await savedOrder.populate('products.productId');
    return savedOrder;
  } catch (err) {
    // Roll back stock decrements if a later item or save fails
    for (const decremented of decrementedItems) {
      await Product.findByIdAndUpdate(decremented.productId, {
        $inc: { stock: decremented.quantity }
      });
    }
    throw err;
  }
}

async function placeOrderWithTransaction(cleanUserName, requestedProducts) {
  const session = await mongoose.startSession();
  try {
    let createdOrderId = null;

    await session.withTransaction(async () => {
      const orderProducts = [];
      let computedTotal = 0;

      for (const item of requestedProducts) {
        const product = await Product.findById(item.productId).session(session);
        if (!product) {
          const notFoundErr = new Error(`Product not found for ID: ${item.productId}`);
          notFoundErr.statusCode = 404;
          throw notFoundErr;
        }

        if (product.stock <= 0) {
          const stockErr = new Error(`Product "${product.productName}" is out of stock`);
          stockErr.statusCode = 400;
          throw stockErr;
        }

        if (item.quantity > product.stock) {
          const stockErr = new Error(
            `Requested quantity (${item.quantity}) exceeds available stock (${product.stock}) for "${product.productName}"`
          );
          stockErr.statusCode = 400;
          throw stockErr;
        }

        const updatedProduct = await Product.findOneAndUpdate(
          { _id: product._id, stock: { $gte: item.quantity } },
          { $inc: { stock: -item.quantity } },
          { new: true, session }
        );

        if (!updatedProduct) {
          const stockErr = new Error(`Insufficient stock for "${product.productName}"`);
          stockErr.statusCode = 400;
          throw stockErr;
        }

        const unitPrice = product.price;
        computedTotal += unitPrice * item.quantity;

        orderProducts.push({
          productId: product._id,
          quantity: item.quantity,
          price: unitPrice
        });
      }

      const [savedOrder] = await Order.create(
        [
          {
            userName: cleanUserName,
            products: orderProducts,
            totalAmount: computedTotal,
            orderStatus: 'Pending'
          }
        ],
        { session }
      );

      createdOrderId = savedOrder._id;
    });

    const populatedOrder = await Order.findById(createdOrderId).populate('products.productId');
    return populatedOrder;
  } finally {
    await session.endSession();
  }
}

// POST /api/orders - Place a new order
router.post('/', async (req, res) => {
  try {
    const { userName, products } = req.body;

    if (!userName || typeof userName !== 'string' || !userName.trim()) {
      return res.status(400).json({ message: 'userName is required and must be a non-empty string' });
    }

    if (!Array.isArray(products) || products.length === 0) {
      return res.status(400).json({ message: 'products must be a non-empty array' });
    }

    for (let i = 0; i < products.length; i += 1) {
      const entry = products[i];
      if (!entry || typeof entry !== 'object') {
        return res.status(400).json({ message: `Invalid product item at index ${i}` });
      }
      if (!entry.productId || !isValidObjectId(entry.productId)) {
        return res.status(400).json({ message: `Invalid productId at index ${i}` });
      }
      if (!isValidPositiveQuantity(entry.quantity)) {
        return res.status(400).json({
          message: `Quantity at index ${i} must be a positive integer greater than zero`
        });
      }
    }

    const cleanUserName = userName.trim();

    let createdOrder;
    try {
      createdOrder = await placeOrderWithTransaction(cleanUserName, products);
    } catch (txErr) {
      if (isTransactionNotSupportedError(txErr)) {
        createdOrder = await placeOrderWithoutTransaction(cleanUserName, products);
      } else {
        throw txErr;
      }
    }

    return res.status(201).json(createdOrder);
  } catch (err) {
    const statusCode = err.statusCode || 400;
    return res.status(statusCode).json({
      message: err.message || 'Failed to place order'
    });
  }
});

// GET /api/orders - Retrieve all orders with populated product details
router.get('/', async (req, res) => {
  try {
    const orders = await Order.find()
      .populate('products.productId')
      .sort({ orderDate: -1 });

    return res.status(200).json(orders);
  } catch (err) {
    return res.status(500).json({
      message: 'Failed to retrieve orders',
      error: err.message
    });
  }
});

// GET /api/orders/:id - Retrieve a specific order by MongoDB ID
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid order ID format' });
    }

    const order = await Order.findById(id).populate('products.productId');
    if (!order) {
      return res.status(404).json({ message: 'Order not found' });
    }

    return res.status(200).json(order);
  } catch (err) {
    return res.status(500).json({
      message: 'Failed to retrieve order',
      error: err.message
    });
  }
});

// PUT /api/orders/:id/status - Update the status of an existing order
router.put('/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { orderStatus } = req.body;

    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid order ID format' });
    }

    if (!orderStatus || typeof orderStatus !== 'string' || !orderStatus.trim()) {
      return res.status(400).json({ message: 'orderStatus is required' });
    }

    const normalizedStatus = orderStatus.trim();
    if (!ORDER_STATUSES.includes(normalizedStatus)) {
      return res.status(400).json({
        message: `Invalid orderStatus "${normalizedStatus}". Allowed values: ${ORDER_STATUSES.join(', ')}`
      });
    }

    const updatedOrder = await Order.findByIdAndUpdate(
      id,
      { orderStatus: normalizedStatus },
      { new: true, runValidators: true }
    ).populate('products.productId');

    if (!updatedOrder) {
      return res.status(404).json({ message: 'Order not found' });
    }

    return res.status(200).json(updatedOrder);
  } catch (err) {
    return res.status(500).json({
      message: 'Failed to update order status',
      error: err.message
    });
  }
});

module.exports = router;