const asyncHandler = require('../utils/asyncHandler');
const { validateRegisterInput, validateLoginInput } = require('../validators/authValidator');
const authService = require('../services/authService');

const register = asyncHandler(async (req, res) => {
  const input = validateRegisterInput(req.body);
  const result = await authService.registerUser(input);

  res.status(201).json({
    success: true,
    message: 'User registered successfully.',
    data: result,
  });
});

const login = asyncHandler(async (req, res) => {
  const input = validateLoginInput(req.body);
  const result = await authService.loginUser(input);

  res.status(200).json({
    success: true,
    message: 'Login successful.',
    data: result,
  });
});

module.exports = {
  register,
  login,
};
