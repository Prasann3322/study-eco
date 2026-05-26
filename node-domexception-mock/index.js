// Use platform's native DOMException
if (typeof globalThis.DOMException !== 'undefined') {
  module.exports = globalThis.DOMException;
} else if (typeof global.DOMException !== 'undefined') {
  module.exports = global.DOMException;
} else {
  // Fallback if not available
  module.exports = class DOMException extends Error {
    constructor(message, name) {
      super(message);
      this.name = name || 'DOMException';
    }
  };
}
