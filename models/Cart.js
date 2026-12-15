const mongoose = require('mongoose');

const cartSchema = new mongoose.Schema({
  userName: {
    type: String,
    required: [true, 'userName is required'],
    trim: true
  },
  productId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: [true, 'productId is required']
  },
  quantity: {
    type: Number,
    required: [true, 'quantity is required'],
    validate: {
      validator: (value) => Number.isInteger(value) && value > 0,
      message: 'Quantity must be a positive integer greater than zero'
    }
  },
  addedAt: {
    type: Date,
    default: Date.now
  }
});

module.exports = mongoose.model('Cart', cartSchema);