const mongoose = require('mongoose');

const emergencyContactSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, trim: true }
});

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, trim: true },
  emergencyContacts: {
    type: [emergencyContactSchema],
    validate: {
      validator: function (v) {
        return v.length >= 1 && v.length <= 5;
      },
      message: 'A user must have between 1 and 5 emergency contacts.'
    }
  },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('User', userSchema);
