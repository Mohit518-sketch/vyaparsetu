process.env.NODE_ENV = 'test';
process.env.MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/vyaparsetu_test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
process.env.OMR_URL = process.env.TEST_OMR_URL || 'http://127.0.0.1:9'; // nothing listens here -> "offline"
process.env.OSRM_CAR_URL = process.env.OSRM_FOOT_URL = process.env.OSRM_BIKE_URL = 'http://127.0.0.1:9';
