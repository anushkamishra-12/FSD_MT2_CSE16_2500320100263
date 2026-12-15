const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();

const Cart = require('../models/Cart');
const Product = require('../models/Product');

function isValidObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id);
}

function isValidPositiveQuantity(qty) {
  return typeof qty === 'number' && !Number.isNaN(qty) && Number.isInteger(qty) && qty > 0;
}

// POST /api/cart - Add a product to the shopping cart
router.post('/', async (req, res) => {
  try {
    const { userName, productId, quantity } = req.body;

    if (!userName || typeof userName !== 'string' || !userName.trim()) {
      return res.status(400).json({ message: 'userName is required and must be a non-empty string' });
    }

    if (!productId || !isValidObjectId(productId)) {
      return res.status(400).json({ message: 'Invalid productId format' });
    }

    if (!isValidPositiveQuantity(quantity)) {
      return res.status(400).json({ message: 'Quantity must be greater than zero' });
    }

    const cleanUserName = userName.trim();
    const product = await Product.findById(productId);

    if (!product) {
      return res.status(404).json({ message: 'Product not found' });
    }

    if (product.stock <= 0) {
      return res.status(400).json({ message: 'Product is out of stock' });
    }

    const existingItem = await Cart.findOne({
      userName: cleanUserName,
      productId: product._id
    });

    const desiredQuantity = existingItem ? existingItem.quantity + quantity : quantity;

    if (desiredQuantity > product.stock) {
      return res.status(400).json({
        message: `Requested quantity (${desiredQuantity}) exceeds available stock (${product.stock})`
      });
    }

    if (existingItem) {
      existingItem.quantity = desiredQuantity;
      existingItem.addedAt = new Date();
      const updatedItem = await existingItem.save();
      await updatedItem.populate('productId');
      return res.status(200).json(updatedItem);
    }

    const cartItem = new Cart({
      userName: cleanUserName,
      productId: product._id,
      quantity
    });

    const savedItem = await cartItem.save();
    await savedItem.populate('productId');
    return res.status(201).json(savedItem);
  } catch (err) {
    return res.status(500).json({ message: 'Failed to add item to cart', error: err.message });
  }
});

// GET /api/cart/:userName - Retrieve all cart items for a user with populated product details
router.get('/:userName', async (req, res) => {
  try {
    const userName = req.params.userName ? req.params.userName.trim() : '';
    if (!userName) {
      return res.status(400).json({ message: 'userName parameter is required' });
    }

    const items = await Cart.find({ userName })
      .populate('productId')
      .sort({ addedAt: -1 });

    return res.status(200).json(items);
  } catch (err) {
    return res.status(500).json({ message: 'Failed to retrieve cart items', error: err.message });
  }
});

// PUT /api/cart/:id - Update the quantity of a cart item
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { quantity } = req.body;

    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid cart item ID format' });
    }

    if (!isValidPositiveQuantity(quantity)) {
      return res.status(400).json({ message: 'Quantity must be greater than zero' });
    }

    const cartItem = await Cart.findById(id);
    if (!cartItem) {
      return res.status(404).json({ message: 'Cart item not found' });
    }

    const product = await Product.findById(cartItem.productId);
    if (!product) {
      return res.status(404).json({ message: 'Associated product not found' });
    }

    if (product.stock <= 0) {
      return res.status(400).json({ message: 'Product is out of stock' });
    }

    if (quantity > product.stock) {
      return res.status(400).json({
        message: `Requested quantity (${quantity}) exceeds available stock (${product.stock})`
      });
    }

    cartItem.quantity = quantity;
    const updatedItem = await cartItem.save();
    await updatedItem.populate('productId');

    return res.status(200).json(updatedItem);
  } catch (err) {
    return res.status(500).json({ message: 'Failed to update cart item', error: err.message });
  }
});

// DELETE /api/cart/:id - Remove an item from the shopping cart
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid cart item ID format' });
    }

    const deletedItem = await Cart.findByIdAndDelete(id);
    if (!deletedItem) {
      return res.status(404).json({ message: 'Cart item not found' });
    }

    return res.status(200).json({
      message: 'Cart item removed successfully',
      deletedItem
    });
  } catch (err) {
    return res.status(500).json({ message: 'Failed to remove cart item', error: err.message });
  }
});

module.exports = router;