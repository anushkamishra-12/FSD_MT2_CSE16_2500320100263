const mongoose = require('mongoose');

const ORDER_STATUSES = ['Pending', 'Processing', 'Shipped', 'Delivered'];

const orderProductSchema = new mongoose.Schema(
  {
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
    price: {
      type: Number,
      required: [true, 'price is required'],
      validate: {
        validator: (value) => typeof value === 'number' && !Number.isNaN(value) && value > 0,
        message: 'Price must be greater than zero'
      }
    }
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema({
  userName: {
    type: String,
    required: [true, 'userName is required'],
    trim: true
  },
  products: {
    type: [orderProductSchema],
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length > 0,
      message: 'At least one product is required in an order'
    }
  },
  totalAmount: {
    type: Number,
    required: [true, 'totalAmount is required'],
    validate: {
      validator: (value) => typeof value === 'number' && !Number.isNaN(value) && value >= 0,
      message: 'totalAmount must be a non-negative number'
    }
  },
  orderStatus: {
    type: String,
    enum: {
      values: ORDER_STATUSES,
      message: `orderStatus must be one of: ${ORDER_STATUSES.join(', ')}`
    },
    default: 'Pending'
  },
  orderDate: {
    type: Date,
    default: Date.now
  }
});

module.exports = mongoose.model('Order', orderSchema);
module.exports.ORDER_STATUSES = ORDER_STATUSES;