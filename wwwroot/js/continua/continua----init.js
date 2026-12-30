/**
 * Continua, the object that the parts of the page are on, each as Continua.Something, in a file of
 * its own.
 *
 * This is the first file in the page's bundle (see Program.cs), and the rest are in the order of
 * their paths, a folder's own files before those of the folders in it.  A part may use those before
 * it as it loads, and any of them after that.
 */
window.Continua = {};
