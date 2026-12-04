const bcrypt = require('bcrypt');
const crypto = require('crypto');
const Client = require('../models/Client');
const { checkPasswordStrength } = require('../util/passwordStrength');
const { sendClientWelcome, sendClientRecoveryEmail } = require('../util/emailer');
const mongoose = require('mongoose');

const TOKEN_EXPIRATION_MS = 30 * 60 * 1000;
const REQUEST_COOLDOWN_MS = 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const CLIENT_RECOVERY_MESSAGE = 'If a client account is registered with that email, a recovery link will be sent.';
const INVALID_CLIENT_TOKEN_MESSAGE = 'This recovery link is invalid or has expired. Please request a new link.';

// 12 random characters, e.g. "q3Zk-8vRt_Lp"
function generateTempPassword() {
  return crypto.randomBytes(9).toString('base64url');
}

exports.requestClientRecovery = async (req, res) => {
  const { email } = req.body || {};
  if (typeof email !== 'string' || email.length > 254 || !EMAIL_PATTERN.test(email.trim())) {
    return res.status(400).json({ error: 'Please enter a valid email address.' });
  }

  try {
    const client = await Client.findOne({ email: email.toLowerCase().trim() });
    if (client) {
      const resetUrl = new URL('/client/reset-password', process.env.PUBLIC_BASE_URL);
      if (process.env.NODE_ENV === 'production' && resetUrl.protocol !== 'https:') {
        throw new Error('Recovery URL must use HTTPS in production.');
      }

      const token = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const now = new Date();
      const result = await Client.updateOne(
        {
          _id: client._id,
          $or: [
            { resetRequestedAt: { $exists: false } },
            { resetRequestedAt: null },
            { resetRequestedAt: { $lt: new Date(now.getTime() - REQUEST_COOLDOWN_MS) } },
          ],
        },
        {
          $set: {
            resetTokenHash: tokenHash,
            resetTokenExpiresAt: new Date(now.getTime() + TOKEN_EXPIRATION_MS),
            resetRequestedAt: now,
          },
        }
      );

      if (result.modifiedCount === 1) {
        resetUrl.searchParams.set('token', token);
        try {
          await sendClientRecoveryEmail(client.email, resetUrl.toString());
        } catch (mailError) {
          console.error('Client recovery email delivery failed:', mailError.message);
          await Client.updateOne(
            { _id: client._id, resetTokenHash: tokenHash },
            { $unset: { resetTokenHash: '', resetTokenExpiresAt: '' } }
          );
        }
      }
    }

    return res.status(200).json({ message: CLIENT_RECOVERY_MESSAGE });
  } catch (error) {
    console.error('Client recovery request error:', error.message);
    return res.status(500).json({
      error: 'Unable to process your recovery request. Please try again.',
    });
  }
};

exports.resetClientPassword = async (req, res) => {
  const { token, newPassword } = req.body || {};
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) {
    return res.status(400).json({
      code: 'INVALID_RECOVERY_TOKEN',
      error: INVALID_CLIENT_TOKEN_MESSAGE,
    });
  }

  try {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const client = await Client.findOne({
      resetTokenHash: tokenHash,
      resetTokenExpiresAt: { $gt: new Date() },
    });
    if (!client) {
      return res.status(400).json({
        code: 'INVALID_RECOVERY_TOKEN',
        error: INVALID_CLIENT_TOKEN_MESSAGE,
      });
    }
    if (typeof newPassword !== 'string') {
      return res.status(400).json({ error: 'Please enter a new password.' });
    }

    const passwordError = checkPasswordStrength(newPassword);
    if (passwordError) return res.status(400).json({ error: passwordError });
    if (await bcrypt.compare(newPassword, client.password)) {
      return res.status(400).json({
        error: 'Your new password must be different from your current password.',
      });
    }

    const result = await Client.updateOne(
      {
        _id: client._id,
        resetTokenHash: tokenHash,
        resetTokenExpiresAt: { $gt: new Date() },
      },
      {
        $set: {
          password: await bcrypt.hash(newPassword, 10),
          mustChangePassword: false,
        },
        $unset: {
          resetTokenHash: '',
          resetTokenExpiresAt: '',
        },
      }
    );
    if (result.modifiedCount !== 1) {
      return res.status(400).json({
        code: 'INVALID_RECOVERY_TOKEN',
        error: INVALID_CLIENT_TOKEN_MESSAGE,
      });
    }

    return res.status(200).json({
      message: 'Password reset successfully. You can now log in.',
    });
  } catch (error) {
    console.error('Client password reset error:', error.message);
    return res.status(500).json({
      error: 'Unable to reset your password. Please try again.',
    });
  }
};

// Admin create client
exports.createClient = async (req, res) => {
  try {
    const { email, firstName, lastName, phoneNumber, address, city, businessName, birthday, tin } = req.body || {};
    const required = ['email', 'firstName', 'lastName', 'phoneNumber', 'address', 'city', 'businessName'];
    const missingField = required.find(k => typeof req.body?.[k] !== 'string' || !req.body[k].trim());
    if (missingField)
        return res.status(400).json({error: `Please recheck missing information: ${missingField} is required.`});
    const normalizedEmail = email.toLowerCase().trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail))
        return res.status(400).json({error: 'Invalid email format.'});
    if (await Client.findOne({email: normalizedEmail}))
        return res.status(409).json({error: 'Client account already exists.'});

    const tempPassword = generateTempPassword();
    const tempPasswordHash = await bcrypt.hash(tempPassword, 10);

    // PH TIN: 9 digits + optional 3-digit branch code, dashes optional
    if (tin && !/^\d{3}-?\d{3}-?\d{3}(-?\d{3})?$/.test(tin.trim()))
      return res.status(400).json({ error: 'Invalid TIN format.' });
    // check if birthday is valid
    if (birthday && isNaN(new Date(birthday)))
      return res.status(400).json({ error: 'Invalid birthday.' });


    const client = await Client.create({
        email, firstName, lastName, phoneNumber, address, city, businessName,
        birthday: birthday || undefined,
        tin: tin || undefined,
        password: tempPasswordHash
    });

    try {
      await sendClientWelcome(client, tempPassword);
    } catch (mailErr) {
        console.error(mailErr);
        await Client.findByIdAndDelete(client._id);
        return res.status(502).json({error: 'Account not created: welcome email could not be sent.'});
    }

    res.status(201).json({
        message: 'New client account created.',
        client: { id: client._id, email: client.email, firstName:  client.firstName, lastName: client.lastName}
        });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'An error occurred. Account not created.' });
  }
};

// Admin edit Client
exports.updateClient = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id))
      return res.status(400).json({ error: 'Invalid client id.' });

    const body = req.body || {};
    const required = ['firstName', 'lastName', 'phoneNumber', 'address', 'city', 'businessName'];
    const updates = {};
    const unset = {};

    for (const k of required) {
      if (body[k] === undefined) continue;
      if (typeof body[k] !== 'string' || !body[k].trim())
        return res.status(400).json({ error: `${k} cannot be empty.` });
      updates[k] = body[k].trim();
    }

    if (body.tin !== undefined) {
      const tin = String(body.tin).trim();
      if (!tin) unset.tin = '';
      else if (!/^\d{3}-?\d{3}-?\d{3}(-?\d{3})?$/.test(tin))
        return res.status(400).json({ error: 'Invalid TIN format.' });
      else updates.tin = tin;
    }

    if (body.birthday !== undefined) {
      if (!body.birthday) unset.birthday = '';
      else if (isNaN(new Date(body.birthday)))
        return res.status(400).json({ error: 'Invalid birthday.' });
      else updates.birthday = body.birthday;
    }

    const change = {};
    if (Object.keys(updates).length) change.$set = updates;
    if (Object.keys(unset).length) change.$unset = unset;
    if (!Object.keys(change).length)
      return res.status(400).json({ error: 'No changes provided.' });

    const client = await Client.findByIdAndUpdate(req.params.id, change, { new: true, runValidators: true })
      .select('-password');
    if (!client) return res.status(404).json({ error: 'Client not found.' });

    res.status(200).json({ message: 'Client updated.', client });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'An error occurred. Client not updated.' });
  }
};

// Admin list all clients 
exports.getClients = async (req, res) => {
  try {
    const clients = await Client.find().select('-password').sort({ createdAt: -1 });
    return res.status(200).json(clients)
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load clients.' });
  }
};

// Client Login
exports.loginClient = async (req, res) => {
  try {
    const {email, password} = req.body || {};
    if (!email || !password || typeof email !== 'string' || typeof password !== 'string')
        return res.status(400).json({error: 'Email and password are required.'});
    const client = await Client.findOne({email: email.toLowerCase().trim()})
        if (!client || !(await bcrypt.compare(password, client.password))) {
            return res.status(401).json({error: 'Invalid email or password.'})
        }
        req.session.isClient = true;
        req.session.clientId = client._id;
        req.session.mustChangePassword = client.mustChangePassword;
    if (req.body.remember) {
      req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000; // 30 days
    }

    res.json({mustChangePassword: client.mustChangePassword});

  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'An error occurred.' });
  }
};

// Client Change Password
exports.changeClientPassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword)
      return res.status(400).json({ error: 'Current and new password are required.' });

    const client = await Client.findById(req.session.clientId);
    if (!client)
      return res.status(404).json({ error: 'Client not found.' });

    if (!(await bcrypt.compare(currentPassword, client.password)))
      return res.status(401).json({ error: 'Current password is incorrect.' });

    const passwordError = checkPasswordStrength(newPassword);
    if (passwordError)
      return res.status(400).json({ error: passwordError });

    if (newPassword === currentPassword)
      return res.status(400).json({ error: 'New password must be different from the current one.' });

    client.password = await bcrypt.hash(newPassword, 10);
    client.mustChangePassword = false;
    await client.save();

    req.session.mustChangePassword = false;
    res.status(200).json({ message: 'Password updated.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'An error has occurred' });
  }
};

// Client Log Out
exports.logoutClient = (req, res) => {
    try {
        req.session.destroy(() => {
            res.json({message: 'Logged out'});
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({error: 'An error has occurred'})
    }
};

// Check client who is logged in
exports.getCurrentClient = async (req, res) => {
  try {
    const clientUser = req.session.clientId;
    const client = await Client.findById(clientUser).select('-password');
        
    if (!client)
      return res.status(404).json({error: 'User not found, cannot retrieve information.'});
        
        res.status(200).json(client);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'An error has occurred' });
  }
};