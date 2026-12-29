const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const crypto = require('crypto');
const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  host: 'smtp.gmail.com',
  port: 465,
  secure: true,
  family: 4,
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});

// 📝 1. PUBLIC SIGNUP ENDPOINT  
router.post('/signup', async (req, res) => {
  try {
    const { firstName, lastName, email, password } = req.body;

    // चेक करें कि यूज़र पहले से मौजूद तो नहीं है
    let user = await User.findOne({ email });
    if (user) return res.status(400).json({ message: 'User already exists' });

    // सुरक्षा के लिए पासवर्ड हैश करना
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    // प्रोडक्शन रूल: नया साइनअप हमेशा डिफ़ॉल्ट 'user' रोल में ही सेव होगा
    user = new User({
      firstName,
      lastName,
      email,
      password: hashedPassword,
      role: 'user' // डेटाबेस मॉडल में यह वैल्यू जाएगी
    });

    await user.save();
    
    // 🎯 फिक्स: स्टेटस 201 के साथ साफ़ रिस्पॉन्स भेजना
    return res.status(201).json({ 
      success: true,
      message: 'Account created successfully!' 
    });
  } catch (err) {
    return res.status(500).json({ message: 'Server error during registration' });
  }
});

// 🔑 2. AUTHENTICATED LOGIN ENDPOINT
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    
    // डेटाबेस से यूज़र और उसका रोल चेक करना
    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ message: 'Invalid Credentials' });

    // पासवर्ड वेरीफाई करना
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ message: 'Invalid Credentials' });

    // सिक्योर JWT टोकन जनरेट करना (इसमें रोल भी शामिल रहेगा)
    const token = jwt.sign(
      { id: user._id, role: user.role }, 
      process.env.JWT_SECRET, 
      { expiresIn: '7d' }
    );

    // 🎯 फिक्स: स्टेटस 200 (OK) को एक्सप्रेस में एक्सप्लिसिटली (Explicitly) सेट करना ताकि फ्रंटएंड को रिस्पॉन्स मिलने में कोई एरर न आए
    return res.status(200).json({ 
      token: token, 
      role: user.role, // ⚡ यह आपके MongoDB Compass से लाइव 'admin' या 'user' उठाएगा
      user: { 
        id: user._id, 
        firstName: user.firstName, 
        email: user.email 
      } 
    });
  } catch (err) {
    return res.status(500).json({ message: 'Server error during authentication' });
  }
});

router.post('/forgot-password', async (req, res) => {
  const { email } = req.body;
  try {
    const user = await User.findOne({ email });
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const resetToken = crypto.randomBytes(32).toString('hex');
    user.resetPasswordToken = crypto.createHash('sha256').update(resetToken).digest('hex');
    user.resetPasswordExpires = Date.now() + 15 * 60 * 1000;
    await user.save();

    const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
    const resetUrl = `${clientUrl}/reset-password/${resetToken}`;

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: user.email,
      subject: 'Macroverse - Password Reset Link',
      text: `Click here to reset your password: ${resetUrl}`
    });

    return res.status(200).json({ success: true, message: 'Reset link sent to your email!' });
  } catch (error) {
    console.error('Forgot password error:', error);
    return res.status(500).json({ success: false, message: 'Email delivery failed' ,error: error.message, });
  }
});

router.post('/reset-password/:token', async (req, res) => {
  try {
    const hashedToken = crypto.createHash('sha256').update(req.params.token).digest('hex');
    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpires: { $gt: Date.now() }
    });
    console.log("Hashed Token:", hashedToken);
    console.log("User Found:", user ? user.email : "NOT FOUND");
    if (!user) return res.status(400).json({ success: false, message: 'Invalid or expired token' });

    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
    }

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(newPassword, salt);
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    await user.save();

    return res.status(200).json({ success: true, message: 'Password reset successful!' });
  } catch (error) {
    console.error('Reset password error:', error);
    return res.status(500).json({ success: false, message: 'Password reset failed' });
  }
});

module.exports = router;