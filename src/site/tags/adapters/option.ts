/** <option> and <optgroup>: choices a <select> reads. */
import { defineTag } from '../contract';
export default ['OPTION', 'OPTGROUP', 'DATALIST'].map((tag) => defineTag({ tag, display: true, extract: () => {} }));
