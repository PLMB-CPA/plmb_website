const mongoose = require('mongoose');
const Remittance = require('../models/Remittance');
const Client = require('../models/Client');
const { TAX_TYPES, REMITTANCE_STATUS } = require('../util/constants');

// TODO: confirm which fields are mandatory
// TODO: confirm enum values

const addRemittanceRecord = async (req, res) => {
    try {
        const { client, taxType, amount, dueDate } = req.body;

        // get admin ID from the session
        const adminId = req.session && req.session.adminId ? req.session.adminId : null;

        if (!adminId) {
            return res.status(401).json({ message: 'Unauthorized: Admin session missing' });
        }

        // validate mandatory fields (null and "" count as missing)
        if (!client || !taxType || amount === undefined || amount === null || amount === '') {
            return res.status(400).json({ message: 'Client, tax type, and amount are required' });
        }

        // check if client ID has a valid format 
        if (!mongoose.isValidObjectId(client)) {
            return res.status(400).json({ message: 'Invalid client id' });
        }
        // check if client ID actually exists
        if (!(await Client.exists({ _id: client }))) {
            return res.status(400).json({ message: 'Client not found' });
        }

        const validTaxTypes = Object.values(TAX_TYPES);
        if (!validTaxTypes.includes(taxType)) {
            return res.status(400).json({ message: 'Invalid tax type selected' });
        }

        const parsedAmount = Number(amount);
        if (typeof amount === 'boolean' || Number.isNaN(parsedAmount) || !Number.isFinite(parsedAmount) || parsedAmount < 0) {
            return res.status(400).json({ message: 'Amount must be a valid positive number' });
        }

        // check if due date uses a valid date format
        if (dueDate && isNaN(new Date(dueDate))) {
            return res.status(400).json({ message: 'Invalid due date' });
        }

        const clientExists = await Client.exists({ _id: client });
        if (!clientExists) {
            return res.status(404).json({ message: 'Client not found' });
        }

        const remittance = await Remittance.create({
            client,
            taxType,
            amount: parsedAmount,
            dueDate: dueDate || null,
            createdBy: adminId,
            lastEditedBy: adminId,
            statusHistory: [{ status: 'Pending', changedAt: new Date() }]
        });

        await remittance.populate([
            { path: 'client', select: 'firstName lastName email' },
            { path: 'lastEditedBy', select: 'username' }
        ]);

        res.status(201).json({ message: 'Remittance record created', remittance });
    } catch (err) {
        console.error('Error creating remittance:', err);
        res.status(400).json({ message: 'Failed to create remittance record' });
    }
};

// get remittance records for authenticated admin page
const getAdminRemittances = async (req, res) => {
    try {
        // Fetches all remittances, sorts by due date
        const remittances = await Remittance.find()
            .sort({ dueDate: 1 })
            .populate('client', 'firstName lastName email')
            .populate('lastEditedBy', 'username');

        res.status(200).json(remittances);
    } catch (err) {
        console.error("Error fetching remittances:", err)
        res.status(500).json({ message: 'Failed to fetch remittances' });
    }
};

const updateRemittanceStatus = async (req, res) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid remittance ID' });
        }

        const { status } = req.body;

        if (!status) {
            return res.status(400).json({ message: 'Status is required' });
        }

        const validStatuses = Object.values(REMITTANCE_STATUS);
        if (!validStatuses.includes(status)) {
            return res.status(400).json({ message: 'Invalid status update' });
        }

        const adminId = req.session && req.session.adminId ? req.session.adminId : null;

        if (!adminId) {
            return res.status(401).json({ message: 'Unauthorized: Admin session missing' });
        }

        const remittance = await Remittance.findByIdAndUpdate(
            req.params.id,
            {
                status,
                lastEditedBy: adminId,
                $push: { statusHistory: { status, changedAt: new Date() } }
            },
            { new: true, runValidators: true }
        )
            .populate('client', 'firstName lastName email')
            .populate('lastEditedBy', 'username');

        if (!remittance) {
            return res.status(404).json({ message: 'Remittance record not found' });
        }

        res.status(200).json({ message: 'Remittance status updated', remittance });
    } catch (err) {
        console.error('Error updating remittance status:', err);
        res.status(400).json({ message: 'Failed to update remittance status' });
    }
};

// get remittance records for a particular client (authenticated client-side page)
// prevent Insecure Direct Object Reference (IDOR)
const getClientRemittances = async (req, res) => {
    try {
        // Ensures clients can only read their own records
        const clientId = req.session && req.session.clientId ? req.session.clientId : null;

        if (!clientId) {
            return res.status(401).json({ message: 'Unauthorized: Session missing' });
        }

        // Fetch only remittances belonging to this specific client
        const remittances = await Remittance.find({ client: clientId })
            .select('taxType amount dueDate status')
            .sort({ dueDate: 1 }); // sort from earliest to farthest

        res.status(200).json(remittances);
    } catch (err) {
        console.error('Error fetching client remittances:', err)
        res.status(500).json({ message: 'Failed to fetch remittances' });
    }
};

const deleteRemittance = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ message: 'Invalid record id' });
        }

    const remittance = await Remittance.findByIdAndDelete(req.params.id);
    if (!remittance) {
      return res.status(404).json({ message: 'Remittance record not found' });
    }
    res.status(200).json({ message: 'Remittance record deleted successfully' });
  } catch (err) {
    console.error('Error deleting remittance:', err)
    res.status(400).json({ message: 'Failed to create remittance record ' });
  }
};


module.exports = {
    addRemittanceRecord,
    getAdminRemittances,
    updateRemittanceStatus,
    deleteRemittance,
    getClientRemittances,
};