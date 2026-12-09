// The standalone script targets Safari 14. These built-ins arrived after its
// JavaScript syntax support and are used while loading the engineering data.
if (!Object.hasOwn) {
  Object.defineProperty(Object, 'hasOwn', {configurable:true, writable:true,
    value(object,key) { return Object.prototype.hasOwnProperty.call(object,key); }});
}
if (!Array.prototype.at) {
  Object.defineProperty(Array.prototype, 'at', {configurable:true, writable:true,
    value(index) {
      const n = Math.trunc(Number(index)) || 0;
      return this[n < 0 ? this.length + n : n];
    }});
}
