
const admin = require('firebase-admin');
const cloudinary = require('cloudinary').v2;

function getServiceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) {
    throw new Error('Missing FIREBASE_SERVICE_ACCOUNT_JSON');
  }

  const account = JSON.parse(raw);

  if (account.private_key) {
    account.private_key = account.private_key.replace(/\\n/g, '\n');
  }

  return account;
}

function getFirebaseAdmin() {
  if (!admin.apps.length) {
    admin.initializeApp({
      credential: admin.credential.cert(getServiceAccount())
    });
  }

  return admin;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({
      error: 'Method not allowed'
    });
  }

  try {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret) {
      return res.status(500).json({
        error: 'Cloudinary environment variables are missing'
      });
    }

    const authorization = req.headers.authorization || '';
    const idToken = authorization.startsWith('Bearer ')
      ? authorization.slice(7)
      : '';

    if (!idToken) {
      return res.status(401).json({
        error: 'Authentication required'
      });
    }

    const firebase = getFirebaseAdmin();
    const decoded = await firebase.auth().verifyIdToken(idToken);

    const adminDoc = await firebase
      .firestore()
      .collection('admins')
      .doc(decoded.uid)
      .get();

    if (!adminDoc.exists || adminDoc.data().uid !== decoded.uid) {
      return res.status(403).json({
        error: 'Admin access required'
      });
    }

    const dataUrl = req.body && req.body.dataUrl;

    const validImage =
      typeof dataUrl === 'string' &&
      /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(dataUrl);

    if (!validImage) {
      return res.status(400).json({
        error: 'A valid JPEG, PNG, or WebP image is required'
      });
    }

    if (Buffer.byteLength(dataUrl, 'utf8') > 4 * 1024 * 1024) {
      return res.status(413).json({
        error: 'Image is too large. Choose a smaller image and try again.'
      });
    }

    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true
    });

    const requestedId = String(
      (req.body && req.body.publicId) || ''
    );

    const publicId = requestedId
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 80) || `product-${Date.now()}`;

    const uploaded = await cloudinary.uploader.upload(dataUrl, {
      folder: 'athar/products',
      public_id: publicId,
      overwrite: true,
      resource_type: 'image',
      allowed_formats: ['jpg', 'jpeg', 'png', 'webp']
    });

    return res.status(200).json({
      secure_url: uploaded.secure_url
    });

  } catch (error) {
    console.error('ATHAR upload error:', error);

    return res.status(500).json({
      error: error.message || 'Image upload failed'
    });
  }
};
