const mongoose = require('mongoose');

const productSchema = new mongoose.Schema({
  productName: {
    type: String,
    required: [true, 'Product name is mandatory'],
    trim: true
  },
  category: {
    type: String,
    required: [true, 'Category is mandatory'],
    trim: true
  },
  price: {
    type: Number,
    required: [true, 'Price is required'],
    validate: {
      validator: (v) => v > 0,
      message: 'Price must be greater than zero'
    }
  },
  stock: {
    type: Number,
    default: 0,
    min: [0, 'Stock cannot be negative']
  },
  description: {
    type: String,
    default: ''
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

module.exports = mongoose.model('Product', productSchema);