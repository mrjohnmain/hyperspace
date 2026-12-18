(function(){var e=Object.defineProperty,t=(e,t,n)=>()=>{if(n)throw n[0];try{return e&&(t=e(e=0)),t}catch(e){throw n=[e],e}},n=(t,n)=>{let r=Object.setPrototypeOf({},null);for(var i in t)e(r,i,{get:t[i],enumerable:!0});return n&1||e(r,Symbol.toStringTag,{value:`Module`}),n&2?r:Object.preventExtensions(r)};function r(e){return e.startsWith(`data:`)?e:`/api/fetch?url=${encodeURIComponent(e)}`}var i,a,o,s,c,l=t((()=>{i={JS_EVAL_TYPE_GLOBAL:0,JS_EVAL_TYPE_MODULE:1,JS_EVAL_TYPE_DIRECT:2,JS_EVAL_TYPE_INDIRECT:3,JS_EVAL_TYPE_MASK:3,JS_EVAL_FLAG_STRICT:8,JS_EVAL_FLAG_STRIP:16,JS_EVAL_FLAG_COMPILE_ONLY:32,JS_EVAL_FLAG_BACKTRACE_BARRIER:64},a={BaseObjects:1,Date:2,Eval:4,StringNormalize:8,RegExp:16,RegExpCompiler:32,JSON:64,Proxy:128,MapSet:256,TypedArrays:512,Promise:1024,BigInt:2048,BigFloat:4096,BigDecimal:8192,OperatorOverloading:16384,BignumExt:32768},o={Pending:0,Fulfilled:1,Rejected:2},s={JS_GPN_STRING_MASK:1,JS_GPN_SYMBOL_MASK:2,JS_GPN_PRIVATE_MASK:4,JS_GPN_ENUM_ONLY:16,JS_GPN_SET_ENUM:32,QTS_GPN_NUMBER_MASK:64,QTS_STANDARD_COMPLIANT_NUMBER:128},c={IsStrictlyEqual:0,IsSameValue:1,IsSameValueZero:2}}));function u(...e){C&&console.log(`quickjs-emscripten:`,...e)}function*d(e){return yield e}function f(e){return d(h(e))}function p(e,t){return(...n)=>h(t.call(e,j,...n))}function m(e,t){return h(t.call(e,j))}function h(e){function t(n){return n.done?n.value:n.value instanceof Promise?n.value.then(n=>t(e.next(n)),n=>t(e.throw(n))):t(e.next(n.value))}return t(e.next())}function g(e,t){let n;try{e.dispose()}catch(e){n=e}if(t&&n)throw Object.assign(t,{message:`${t.message}
 Then, failed to dispose scope: ${n.message}`,disposeError:n}),t;if(t||n)throw t||n}function _(e){let t=e?Array.from(e):[];function n(){return t.forEach(e=>e.alive?e.dispose():void 0)}function r(){return t.some(e=>e.alive)}return Object.defineProperty(t,fe,{configurable:!0,enumerable:!1,value:n}),Object.defineProperty(t,"dispose",{configurable:!0,enumerable:!1,value:n}),Object.defineProperty(t,"alive",{configurable:!0,enumerable:!1,get:r}),t}function v(e){return!!(e&&(typeof e==`object`||typeof e==`function`)&&`alive`in e&&typeof e.alive==`boolean`&&`dispose`in e&&typeof e.dispose==`function`)}function y(e){if(!e)return 0;let t=0;for(let[n,r]of Object.entries(e)){if(!(n in a))throw new O(n);r&&(t|=a[n])}return t}function b(e){if(typeof e==`number`)return e;if(e===void 0)return 0;let{type:t,strict:n,strip:r,compileOnly:a,backtraceBarrier:o}=e,s=0;return t===`global`&&(s|=i.JS_EVAL_TYPE_GLOBAL),t===`module`&&(s|=i.JS_EVAL_TYPE_MODULE),n&&(s|=i.JS_EVAL_FLAG_STRICT),r&&(s|=i.JS_EVAL_FLAG_STRIP),a&&(s|=i.JS_EVAL_FLAG_COMPILE_ONLY),o&&(s|=i.JS_EVAL_FLAG_BACKTRACE_BARRIER),s}function x(e){if(typeof e==`number`)return e;if(e===void 0)return 0;let{strings:t,symbols:n,quickjsPrivate:r,onlyEnumerable:i,numbers:a,numbersAsStrings:o}=e,c=0;return t&&(c|=s.JS_GPN_STRING_MASK),n&&(c|=s.JS_GPN_SYMBOL_MASK),r&&(c|=s.JS_GPN_PRIVATE_MASK),i&&(c|=s.JS_GPN_ENUM_ONLY),a&&(c|=s.QTS_GPN_NUMBER_MASK),o&&(c|=s.QTS_STANDARD_COMPLIANT_NUMBER),c}function ee(...e){let t=[];for(let n of e)n!==void 0&&(t=t.concat(n));return t}function te(e){return e>>8}function ne(e,t){t.interruptHandler&&e.setInterruptHandler(t.interruptHandler),t.maxStackSizeBytes!==void 0&&e.setMaxStackSize(t.maxStackSizeBytes),t.memoryLimitBytes!==void 0&&e.setMemoryLimit(t.memoryLimitBytes)}function S(e,t){t.moduleLoader&&e.setModuleLoader(t.moduleLoader),t.shouldInterrupt&&e.setInterruptHandler(t.shouldInterrupt),t.memoryLimitBytes!==void 0&&e.setMemoryLimit(t.memoryLimitBytes),t.maxStackSizeBytes!==void 0&&e.setMaxStackSize(t.maxStackSizeBytes)}var re,ie,C,ae,w,oe,T,se,E,D,ce,le,O,k,ue,de,A,j,M,fe,N,P,F,I,L,pe,me,he,R,z,B,ge,V,_e,ve,H,ye,be,xe,Se,Ce,we,Te,Ee,De=t((()=>{l(),re=Object.defineProperty,ie=(e,t)=>{for(var n in t)re(e,n,{get:t[n],enumerable:!0})},C=!1,ae={},ie(ae,{QuickJSAsyncifyError:()=>E,QuickJSAsyncifySuspended:()=>D,QuickJSEmptyGetOwnPropertyNames:()=>ue,QuickJSEmscriptenModuleError:()=>le,QuickJSHostRefInvalid:()=>A,QuickJSHostRefRangeExceeded:()=>de,QuickJSMemoryLeakDetected:()=>ce,QuickJSNotImplemented:()=>se,QuickJSPromisePending:()=>k,QuickJSUnknownIntrinsic:()=>O,QuickJSUnwrapError:()=>w,QuickJSUseAfterFree:()=>T,QuickJSWrongOwner:()=>oe}),w=class extends Error{constructor(e,t){let n=typeof e==`object`&&e&&`message`in e?String(e.message):String(e);super(n),this.cause=e,this.context=t,this.name=`QuickJSUnwrapError`}},oe=class extends Error{constructor(){super(...arguments),this.name=`QuickJSWrongOwner`}},T=class extends Error{constructor(){super(...arguments),this.name=`QuickJSUseAfterFree`}},se=class extends Error{constructor(){super(...arguments),this.name=`QuickJSNotImplemented`}},E=class extends Error{constructor(){super(...arguments),this.name=`QuickJSAsyncifyError`}},D=class extends Error{constructor(){super(...arguments),this.name=`QuickJSAsyncifySuspended`}},ce=class extends Error{constructor(){super(...arguments),this.name=`QuickJSMemoryLeakDetected`}},le=class extends Error{constructor(){super(...arguments),this.name=`QuickJSEmscriptenModuleError`}},O=class extends TypeError{constructor(){super(...arguments),this.name=`QuickJSUnknownIntrinsic`}},k=class extends Error{constructor(){super(...arguments),this.name=`QuickJSPromisePending`}},ue=class extends Error{constructor(){super(...arguments),this.name=`QuickJSEmptyGetOwnPropertyNames`}},de=class extends Error{constructor(){super(...arguments),this.name=`QuickJSHostRefRangeExceeded`}},A=class extends Error{constructor(){super(...arguments),this.name=`QuickJSHostRefInvalid`}},j=d,j.of=f,M=class{[Symbol.dispose](){return this.dispose()}},fe=Symbol.dispose??Symbol.for(`Symbol.dispose`),N=M.prototype,N[fe]||(N[fe]=function(){return this.dispose()}),P=class e extends M{constructor(e,t,n,r){super(),this._value=e,this.copier=t,this.disposer=n,this._owner=r,this._alive=!0,this._constructorStack=C?(/* @__PURE__ */ Error(`Lifetime constructed`)).stack:void 0}get alive(){return this._alive}get value(){return this.assertAlive(),this._value}get owner(){return this._owner}get dupable(){return!!this.copier}dup(){if(this.assertAlive(),!this.copier)throw Error(`Non-dupable lifetime`);return new e(this.copier(this._value),this.copier,this.disposer,this._owner)}consume(e){this.assertAlive();let t=e(this);return this.dispose(),t}map(e){return this.assertAlive(),e(this)}tap(e){return e(this),this}dispose(){this.assertAlive(),this.disposer&&this.disposer(this._value),this._alive=!1}assertAlive(){if(!this.alive)throw this._constructorStack?new T(`Lifetime not alive
${this._constructorStack}
Lifetime used`):new T(`Lifetime not alive`)}},F=class extends P{constructor(e,t){super(e,void 0,void 0,t)}get dupable(){return!0}dup(){return this}dispose(){}},I=class extends P{constructor(e,t,n,r){super(e,t,n,r)}dispose(){this._alive=!1}},L=class e extends M{constructor(){super(...arguments),this._disposables=new P(/* @__PURE__ */ new Set),this.manage=e=>(this._disposables.value.add(e),e)}static withScope(t){let n=new e,r;try{return t(n)}catch(e){throw r=e,e}finally{g(n,r)}}static withScopeMaybeAsync(t,n){return m(void 0,function*(r){let i=new e,a;try{return yield*r.of(n.call(t,r,i))}catch(e){throw a=e,e}finally{g(i,a)}})}static async withScopeAsync(t){let n=new e,r;try{return await t(n)}catch(e){throw r=e,e}finally{g(n,r)}}get alive(){return this._disposables.alive}dispose(){let e=Array.from(this._disposables.value.values()).reverse();for(let t of e)t.alive&&t.dispose();this._disposables.dispose()}},pe=class e extends M{static success(e){return new me(e)}static fail(e,t){return new he(e,t)}static is(t){return t instanceof e}},me=class extends pe{constructor(e){super(),this.value=e}get alive(){return!v(this.value)||this.value.alive}dispose(){v(this.value)&&this.value.dispose()}unwrap(){return this.value}unwrapOr(e){return this.value}},he=class extends pe{constructor(e,t){super(),this.error=e,this.onUnwrap=t}get alive(){return!v(this.error)||this.error.alive}dispose(){v(this.error)&&this.error.dispose()}unwrap(){throw this.onUnwrap(this),this.error}unwrapOr(e){return e}},R=pe,z=class extends M{constructor(e){super(),this.resolve=e=>{this.resolveHandle.alive&&(this.context.unwrapResult(this.context.callFunction(this.resolveHandle,this.context.undefined,e||this.context.undefined)).dispose(),this.disposeResolvers(),this.onSettled())},this.reject=e=>{this.rejectHandle.alive&&(this.context.unwrapResult(this.context.callFunction(this.rejectHandle,this.context.undefined,e||this.context.undefined)).dispose(),this.disposeResolvers(),this.onSettled())},this.dispose=()=>{this.handle.alive&&this.handle.dispose(),this.disposeResolvers()},this.context=e.context,this.owner=e.context.runtime,this.handle=e.promiseHandle,this.settled=new Promise(e=>{this.onSettled=e}),this.resolveHandle=e.resolveHandle,this.rejectHandle=e.rejectHandle}get alive(){return this.handle.alive||this.resolveHandle.alive||this.rejectHandle.alive}disposeResolvers(){this.resolveHandle.alive&&this.resolveHandle.dispose(),this.rejectHandle.alive&&this.rejectHandle.dispose()}},B=class{constructor(e){this.module=e}toPointerArray(e){let t=new Int32Array(e.map(e=>e.value)),n=t.length*t.BYTES_PER_ELEMENT,r=this.module._malloc(n);return new Uint8Array(this.module.HEAPU8.buffer,r,n).set(new Uint8Array(t.buffer)),new P(r,void 0,e=>this.module._free(e))}newTypedArray(e,t){let n=new e(Array(t).fill(0)),r=n.length*n.BYTES_PER_ELEMENT,i=this.module._malloc(r),a=new e(this.module.HEAPU8.buffer,i,t);return a.set(n),new P({typedArray:a,ptr:i},void 0,e=>this.module._free(e.ptr))}newMutablePointerArray(e){return this.newTypedArray(Int32Array,e)}newHeapCharPointer(e){let t=this.module.lengthBytesUTF8(e),n=t+1,r=this.module._malloc(n);return this.module.stringToUTF8(e,r,n),new P({ptr:r,strlen:t},void 0,e=>this.module._free(e.ptr))}newHeapBufferPointer(e){let t=e.byteLength,n=this.module._malloc(t);return this.module.HEAPU8.set(e,n),new P({pointer:n,numBytes:t},void 0,e=>this.module._free(e.pointer))}consumeHeapCharPointer(e){let t=this.module.UTF8ToString(e);return this.module._free(e),t}},ge=Object.freeze({BaseObjects:!0,Date:!0,Eval:!0,StringNormalize:!0,RegExp:!0,JSON:!0,Proxy:!0,MapSet:!0,TypedArrays:!0,Promise:!0}),V=class extends M{constructor(e,t){super(),this.handle=e,this.context=t,this._isDone=!1,this.owner=t.runtime}[Symbol.iterator](){return this}next(e){if(!this.alive||this._isDone)return{done:!0,value:void 0};let t=this._next??=this.context.getProp(this.handle,`next`);return this.callIteratorMethod(t,e)}return(e){if(!this.alive)return{done:!0,value:void 0};let t=this.context.getProp(this.handle,`return`);if(t===this.context.undefined&&e===void 0)return this.dispose(),{done:!0,value:void 0};let n=this.callIteratorMethod(t,e);return t.dispose(),this.dispose(),n}throw(e){if(!this.alive)return{done:!0,value:void 0};let t=e instanceof P?e:this.context.newError(e),n=this.context.getProp(this.handle,`throw`),r=this.callIteratorMethod(n,e);return t.alive&&t.dispose(),n.dispose(),this.dispose(),r}get alive(){return this.handle.alive}dispose(){this._isDone=!0,this.handle.dispose(),this._next?.dispose()}callIteratorMethod(e,t){let n=t?this.context.callFunction(e,this.handle,t):this.context.callFunction(e,this.handle);if(n.error)return this.dispose(),{value:n};let r=this.context.getProp(n.value,`done`).consume(e=>this.context.dump(e)),i=this.context.getProp(n.value,`value`);return n.value.dispose(),r&&this.dispose(),{value:R.success(i),done:r}}},_e=-0x80000000,ve=0x7fffffff,H=0,ye=class{constructor(){this.nextId=_e,this.freelist=[],this.groups=/* @__PURE__ */ new Map}put(e){let t=this.allocateId(),n=te(t),r=this.groups.get(n);return r||(r=/* @__PURE__ */ new Map,this.groups.set(n,r)),r.set(t,e),t}get(e){if(e===H)throw new A(`no host reference id defined`);let t=te(e),n=this.groups.get(t);if(!n)throw new A(`host reference id ${e} is not defined`);let r=n.get(e);if(!r)throw new A(`host reference id ${e} is not defined`);return r}delete(e){if(e===H)throw new A(`no host reference id defined`);let t=te(e),n=this.groups.get(t);if(!n)throw new A(`host reference id ${e} is not defined`);n.delete(e),n.size===0&&this.groups.delete(t),this.freelist.push(e)}allocateId(){if(this.freelist.length>0)return this.freelist.shift();if(this.nextId===H&&this.nextId++,this.nextId>ve)throw new de(`HostRefMap: too many host refs created without disposing. Max simultaneous host refs: ${ve-_e}`);return this.nextId++}},be=class extends M{constructor(e,t,n){if(n===H)throw new A(`cannot create HostRef with undefined id`);super(),this.runtime=e,this.handle=t,this.id=n}get alive(){return this.handle.alive}dispose(){this.handle.dispose()}get value(){return this.runtime.hostRefs.get(this.id)}},xe=class extends B{constructor(e){super(e.module),this.scope=new L,this.copyJSValue=e=>this.ffi.QTS_DupValuePointer(this.ctx.value,e),this.freeJSValue=e=>{this.ffi.QTS_FreeValuePointer(this.ctx.value,e)},e.ownedLifetimes?.forEach(e=>this.scope.manage(e)),this.owner=e.owner,this.module=e.module,this.ffi=e.ffi,this.rt=e.rt,this.ctx=this.scope.manage(e.ctx)}get alive(){return this.scope.alive}dispose(){return this.scope.dispose()}[Symbol.dispose](){return this.dispose()}manage(e){return this.scope.manage(e)}consumeJSCharPointer(e){let t=this.module.UTF8ToString(e);return this.ffi.QTS_FreeCString(this.ctx.value,e),t}heapValueHandle(e,t){let n=t?e=>{t(),this.freeJSValue(e)}:this.freeJSValue;return new P(e,this.copyJSValue,n,this.owner)}staticHeapValueHandle(e){return this.manage(this.heapValueHandle(e)),new F(e,this.owner)}},Se=class extends M{constructor(e){super(),this._undefined=void 0,this._null=void 0,this._false=void 0,this._true=void 0,this._global=void 0,this._BigInt=void 0,this._Symbol=void 0,this._SymbolIterator=void 0,this._SymbolAsyncIterator=void 0,this.cToHostCallbacks={callFunction:(e,t,n,r,i)=>{if(e!==this.ctx.value)throw Error(`QuickJSContext instance received C -> JS call with mismatched ctx`);let a=this.getFunction(i);return L.withScopeMaybeAsync(this,function*(e,i){let o=i.manage(new I(t,this.memory.copyJSValue,this.memory.freeJSValue,this.runtime)),s=Array(n);for(let e=0;e<n;e++){let t=this.ffi.QTS_ArgvGetJSValueConstPointer(r,e);s[e]=i.manage(new I(t,this.memory.copyJSValue,this.memory.freeJSValue,this.runtime))}try{let t=yield*e(a.apply(o,s));if(t){if(`error`in t&&t.error)throw this.runtime.debugLog(`throw error`,t.error),t.error;let e=i.manage(t instanceof P?t:t.value);return this.ffi.QTS_DupValuePointer(this.ctx.value,e.value)}return 0}catch(e){return this.errorToHandle(e).consume(e=>this.ffi.QTS_Throw(this.ctx.value,e.value))}})}},this.runtime=e.runtime,this.module=e.module,this.ffi=e.ffi,this.rt=e.rt,this.ctx=e.ctx,this.memory=new xe({...e,owner:this.runtime}),e.callbacks.setContextCallbacks(this.ctx.value,this.cToHostCallbacks),this.dump=this.dump.bind(this),this.getString=this.getString.bind(this),this.getNumber=this.getNumber.bind(this),this.resolvePromise=this.resolvePromise.bind(this),this.uint32Out=this.memory.manage(this.memory.newTypedArray(Uint32Array,1))}get alive(){return this.memory.alive}dispose(){this.memory.dispose()}get undefined(){if(this._undefined)return this._undefined;let e=this.ffi.QTS_GetUndefined();return this._undefined=new F(e)}get null(){if(this._null)return this._null;let e=this.ffi.QTS_GetNull();return this._null=new F(e)}get true(){if(this._true)return this._true;let e=this.ffi.QTS_GetTrue();return this._true=new F(e)}get false(){if(this._false)return this._false;let e=this.ffi.QTS_GetFalse();return this._false=new F(e)}get global(){if(this._global)return this._global;let e=this.ffi.QTS_GetGlobalObject(this.ctx.value);return this._global=this.memory.staticHeapValueHandle(e),this._global}newNumber(e){return this.memory.heapValueHandle(this.ffi.QTS_NewFloat64(this.ctx.value,e))}newString(e){let t=this.memory.newHeapCharPointer(e).consume(e=>this.ffi.QTS_NewString(this.ctx.value,e.value.ptr));return this.memory.heapValueHandle(t)}newUniqueSymbol(e){let t=(typeof e==`symbol`?e.description:e)??``,n=this.memory.newHeapCharPointer(t).consume(e=>this.ffi.QTS_NewSymbol(this.ctx.value,e.value.ptr,0));return this.memory.heapValueHandle(n)}newSymbolFor(e){let t=(typeof e==`symbol`?e.description:e)??``,n=this.memory.newHeapCharPointer(t).consume(e=>this.ffi.QTS_NewSymbol(this.ctx.value,e.value.ptr,1));return this.memory.heapValueHandle(n)}getWellKnownSymbol(e){return this._Symbol??=this.memory.manage(this.getProp(this.global,`Symbol`)),this.getProp(this._Symbol,e)}newBigInt(e){if(!this._BigInt){let e=this.getProp(this.global,`BigInt`);this.memory.manage(e),this._BigInt=new F(e.value,this.runtime)}let t=this._BigInt,n=String(e);return this.newString(n).consume(e=>this.unwrapResult(this.callFunction(t,this.undefined,e)))}newObject(e){e&&this.runtime.assertOwned(e);let t=e?this.ffi.QTS_NewObjectProto(this.ctx.value,e.value):this.ffi.QTS_NewObject(this.ctx.value);return this.memory.heapValueHandle(t)}newArray(){let e=this.ffi.QTS_NewArray(this.ctx.value);return this.memory.heapValueHandle(e)}newArrayBuffer(e){let t=new Uint8Array(e),n=this.memory.newHeapBufferPointer(t),r=this.ffi.QTS_NewArrayBuffer(this.ctx.value,n.value.pointer,t.length);return this.memory.heapValueHandle(r)}newPromise(e){let t=L.withScope(e=>{let t=e.manage(this.memory.newMutablePointerArray(2)),n=this.ffi.QTS_NewPromiseCapability(this.ctx.value,t.value.ptr),r=this.memory.heapValueHandle(n),[i,a]=Array.from(t.value.typedArray).map(e=>this.memory.heapValueHandle(e));return new z({context:this,promiseHandle:r,resolveHandle:i,rejectHandle:a})});return e&&typeof e==`function`&&(e=new Promise(e)),e&&Promise.resolve(e).then(t.resolve,e=>e instanceof P?t.reject(e):this.newError(e).consume(t.reject)),t}newFunction(e,t){let n=typeof e==`function`?e:t;if(!n)throw TypeError(`Expected a function`);return this.newFunctionWithOptions({name:typeof e==`string`?e:void 0,length:n.length,isConstructor:!1,fn:n})}newConstructorFunction(e,t){let n=typeof e==`function`?e:t;if(!n)throw TypeError(`Expected a function`);return this.newFunctionWithOptions({name:typeof e==`string`?e:void 0,length:n.length,isConstructor:!0,fn:n})}newFunctionWithOptions(e){let{name:t,length:n,isConstructor:r,fn:i}=e,a=this.runtime.hostRefs.put(i);try{return this.memory.heapValueHandle(this.ffi.QTS_NewFunction(this.ctx.value,t??``,n,r,a))}catch(e){throw this.runtime.hostRefs.delete(a),e}}newError(e){let t=this.memory.heapValueHandle(this.ffi.QTS_NewError(this.ctx.value));return e&&typeof e==`object`?(e.name!==void 0&&this.newString(e.name).consume(e=>this.setProp(t,`name`,e)),e.message!==void 0&&this.newString(e.message).consume(e=>this.setProp(t,`message`,e))):typeof e==`string`?this.newString(e).consume(e=>this.setProp(t,`message`,e)):e!==void 0&&this.newString(String(e)).consume(e=>this.setProp(t,`message`,e)),t}newHostRef(e){let t=this.runtime.hostRefs.put(e);try{let e=this.memory.heapValueHandle(this.ffi.QTS_NewHostRef(this.ctx.value,t));return new be(this.runtime,e,t)}catch(e){throw this.runtime.hostRefs.delete(t),e}}toHostRef(e){let t=this.ffi.QTS_GetHostRefId(e.value);if(t!==0)return this.runtime.hostRefs.get(t),new be(this.runtime,e.dup(),t)}unwrapHostRef(e){let t=this.ffi.QTS_GetHostRefId(e.value);if(t===0)throw new A(`handle is not a HostRef`);return this.runtime.hostRefs.get(t)}typeof(e){return this.runtime.assertOwned(e),this.memory.consumeHeapCharPointer(this.ffi.QTS_Typeof(this.ctx.value,e.value))}getNumber(e){return this.runtime.assertOwned(e),this.ffi.QTS_GetFloat64(this.ctx.value,e.value)}getString(e){return this.runtime.assertOwned(e),this.memory.consumeJSCharPointer(this.ffi.QTS_GetString(this.ctx.value,e.value))}getSymbol(e){this.runtime.assertOwned(e);let t=this.memory.consumeJSCharPointer(this.ffi.QTS_GetSymbolDescriptionOrKey(this.ctx.value,e.value));return this.ffi.QTS_IsGlobalSymbol(this.ctx.value,e.value)?Symbol.for(t):Symbol(t)}getBigInt(e){this.runtime.assertOwned(e);let t=this.getString(e);return BigInt(t)}getArrayBuffer(e){this.runtime.assertOwned(e);let t=this.ffi.QTS_GetArrayBufferLength(this.ctx.value,e.value),n=this.ffi.QTS_GetArrayBuffer(this.ctx.value,e.value);if(!n)throw Error(`Couldn't allocate memory to get ArrayBuffer`);return new P(this.module.HEAPU8.subarray(n,n+t),void 0,()=>this.module._free(n))}getPromiseState(e){this.runtime.assertOwned(e);let t=this.ffi.QTS_PromiseState(this.ctx.value,e.value);if(t<0)return{type:`fulfilled`,value:e,notAPromise:!0};if(t===o.Pending)return{type:`pending`,get error(){return new k(`Cannot unwrap a pending promise`)}};let n=this.ffi.QTS_PromiseResult(this.ctx.value,e.value),r=this.memory.heapValueHandle(n);if(t===o.Fulfilled)return{type:`fulfilled`,value:r};if(t===o.Rejected)return{type:`rejected`,error:r};throw r.dispose(),/* @__PURE__ */ Error(`Unknown JSPromiseStateEnum: ${t}`)}resolvePromise(e){this.runtime.assertOwned(e);let t=L.withScope(t=>{let n=t.manage(this.getProp(this.global,`Promise`)),r=t.manage(this.getProp(n,`resolve`));return this.callFunction(r,n,e)});return t.error?Promise.resolve(t):new Promise(e=>{L.withScope(n=>{let r=n.manage(this.newFunction(`resolve`,t=>{e(this.success(t&&t.dup()))})),i=n.manage(this.newFunction(`reject`,t=>{e(this.fail(t&&t.dup()))})),a=n.manage(t.value),o=n.manage(this.getProp(a,`then`));this.callFunction(o,a,r,i).unwrap().dispose()})})}isEqual(e,t,n=c.IsStrictlyEqual){if(e===t)return!0;this.runtime.assertOwned(e),this.runtime.assertOwned(t);let r=this.ffi.QTS_IsEqual(this.ctx.value,e.value,t.value,n);if(r===-1)throw new se(`WASM variant does not expose equality`);return!!r}eq(e,t){return this.isEqual(e,t,c.IsStrictlyEqual)}sameValue(e,t){return this.isEqual(e,t,c.IsSameValue)}sameValueZero(e,t){return this.isEqual(e,t,c.IsSameValueZero)}getProp(e,t){this.runtime.assertOwned(e);let n;return n=typeof t==`number`&&t>=0?this.ffi.QTS_GetPropNumber(this.ctx.value,e.value,t):this.borrowPropertyKey(t).consume(t=>this.ffi.QTS_GetProp(this.ctx.value,e.value,t.value)),this.memory.heapValueHandle(n)}getLength(e){if(this.runtime.assertOwned(e),!(this.ffi.QTS_GetLength(this.ctx.value,this.uint32Out.value.ptr,e.value)<0))return this.uint32Out.value.typedArray[0]}getOwnPropertyNames(e,t={strings:!0,numbersAsStrings:!0}){this.runtime.assertOwned(e),e.value;let n=x(t);if(n===0)throw new ue(`No options set, will return an empty array`);return L.withScope(t=>{let r=t.manage(this.memory.newMutablePointerArray(1)),i=this.ffi.QTS_GetOwnPropertyNames(this.ctx.value,r.value.ptr,this.uint32Out.value.ptr,e.value,n);if(i)return this.fail(this.memory.heapValueHandle(i));let a=this.uint32Out.value.typedArray[0],o=r.value.typedArray[0],s=new Uint32Array(this.module.HEAP8.buffer,o,a),c=Array.from(s).map(e=>this.memory.heapValueHandle(e));return this.ffi.QTS_FreeVoidPointer(this.ctx.value,o),this.success(_(c))})}getIterator(e){let t=this._SymbolIterator??=this.memory.manage(this.getWellKnownSymbol(`iterator`));return L.withScope(n=>{let r=n.manage(this.getProp(e,t)),i=this.callFunction(r,e);return i.error?i:this.success(new V(i.value,this))})}setProp(e,t,n){this.runtime.assertOwned(e),this.borrowPropertyKey(t).consume(t=>this.ffi.QTS_SetProp(this.ctx.value,e.value,t.value,n.value))}defineProp(e,t,n){this.runtime.assertOwned(e),L.withScope(r=>{let i=r.manage(this.borrowPropertyKey(t)),a=n.value||this.undefined,o=!!n.configurable,s=!!n.enumerable,c=!!n.value,l=n.get?r.manage(this.newFunction(n.get.name,n.get)):this.undefined,u=n.set?r.manage(this.newFunction(n.set.name,n.set)):this.undefined;this.ffi.QTS_DefineProp(this.ctx.value,e.value,i.value,a.value,l.value,u.value,o,s,c)})}callFunction(e,t,...n){this.runtime.assertOwned(e);let r,i=n[0];r=i===void 0||Array.isArray(i)?i??[]:n;let a=this.memory.toPointerArray(r).consume(n=>this.ffi.QTS_Call(this.ctx.value,e.value,t.value,r.length,n.value)),o=this.ffi.QTS_ResolveException(this.ctx.value,a);return o?(this.ffi.QTS_FreeValuePointer(this.ctx.value,a),this.fail(this.memory.heapValueHandle(o))):this.success(this.memory.heapValueHandle(a))}callMethod(e,t,n=[]){return this.getProp(e,t).consume(t=>this.callFunction(t,e,n))}evalCode(e,t=`eval.js`,n){let r=+(n===void 0),i=b(n),a=this.memory.newHeapCharPointer(e).consume(e=>this.ffi.QTS_Eval(this.ctx.value,e.value.ptr,e.value.strlen,t,r,i)),o=this.ffi.QTS_ResolveException(this.ctx.value,a);return o?(this.ffi.QTS_FreeValuePointer(this.ctx.value,a),this.fail(this.memory.heapValueHandle(o))):this.success(this.memory.heapValueHandle(a))}throw(e){return this.errorToHandle(e).consume(e=>this.ffi.QTS_Throw(this.ctx.value,e.value))}borrowPropertyKey(e){return typeof e==`number`?this.newNumber(e):typeof e==`string`?this.newString(e):new F(e.value,this.runtime)}getMemory(e){if(e===this.rt.value)return this.memory;throw Error(`Private API. Cannot get memory from a different runtime`)}dump(e){this.runtime.assertOwned(e);let t=this.typeof(e);if(t===`string`)return this.getString(e);if(t===`number`)return this.getNumber(e);if(t===`bigint`)return this.getBigInt(e);if(t===`undefined`)return;if(t===`symbol`)return this.getSymbol(e);let n=this.getPromiseState(e);if(n.type===`fulfilled`&&!n.notAPromise)return e.dispose(),{type:n.type,value:n.value.consume(this.dump)};if(n.type===`pending`)return e.dispose(),{type:n.type};if(n.type===`rejected`)return e.dispose(),{type:n.type,error:n.error.consume(this.dump)};let r=this.memory.consumeJSCharPointer(this.ffi.QTS_Dump(this.ctx.value,e.value));try{return JSON.parse(r)}catch{return r}}unwrapResult(e){if(e.error){let t=`context`in e.error?e.error.context:this,n=e.error.consume(e=>this.dump(e));if(n&&typeof n==`object`&&typeof n.message==`string`){let{message:e,name:r,stack:i,...a}=n,o=new w(n,t);typeof r==`string`&&(o.name=n.name),o.message=e;let s=o.stack;throw typeof i==`string`&&(o.stack=`${r}: ${e}
${n.stack}Host: ${s}`),Object.assign(o,a),o}throw new w(n)}return e.value}[Symbol.for(`nodejs.util.inspect.custom`)](){return this.alive?`${this.constructor.name} { ctx: ${this.ctx.value} rt: ${this.rt.value} }`:`${this.constructor.name} { disposed }`}getFunction(e){let t=this.runtime.hostRefs.get(e);if(typeof t!=`function`)throw Error(`Host reference ${e} is not a function`);return t}errorToHandle(e){return e instanceof P?e:this.newError(e)}encodeBinaryJSON(e){let t=this.ffi.QTS_bjson_encode(this.ctx.value,e.value);return this.memory.heapValueHandle(t)}decodeBinaryJSON(e){let t=this.ffi.QTS_bjson_decode(this.ctx.value,e.value);return this.memory.heapValueHandle(t)}success(e){return R.success(e)}fail(e){return R.fail(e,e=>this.unwrapResult(e))}},Ce=class extends M{constructor(e){super(),this.scope=new L,this.contextMap=/* @__PURE__ */ new Map,this.hostRefs=new ye,this._debugMode=!1,this.cToHostCallbacks={freeHostRef:(e,t)=>{if(e!==this.rt.value)throw Error(`Runtime pointer mismatch`);this.hostRefs.delete(t)},shouldInterrupt:e=>{if(e!==this.rt.value)throw Error(`QuickJSContext instance received C -> JS interrupt with mismatched rt`);let t=this.interruptHandler;if(!t)throw Error(`QuickJSContext had no interrupt handler`);return+!!t(this)},loadModuleSource:p(this,function*(e,t,n,r){let i=this.moduleLoader;if(!i)throw Error(`Runtime has no module loader`);if(t!==this.rt.value)throw Error(`Runtime pointer mismatch`);let a=this.contextMap.get(n)??this.newContext({contextPointer:n});try{let t=yield*e(i(r,a));if(typeof t==`object`&&`error`in t&&t.error)throw this.debugLog(`cToHostLoadModule: loader returned error`,t.error),t.error;let n=typeof t==`string`?t:`value`in t?t.value:t;return this.memory.newHeapCharPointer(n).value.ptr}catch(e){return this.debugLog(`cToHostLoadModule: caught error`,e),a.throw(e),0}}),normalizeModule:p(this,function*(e,t,n,r,i){let a=this.moduleNormalizer;if(!a)throw Error(`Runtime has no module normalizer`);if(t!==this.rt.value)throw Error(`Runtime pointer mismatch`);let o=this.contextMap.get(n)??this.newContext({contextPointer:n});try{let t=yield*e(a(r,i,o));if(typeof t==`object`&&`error`in t&&t.error)throw this.debugLog(`cToHostNormalizeModule: normalizer returned error`,t.error),t.error;let n=typeof t==`string`?t:t.value;return o.getMemory(this.rt.value).newHeapCharPointer(n).value.ptr}catch(e){return this.debugLog(`normalizeModule: caught error`,e),o.throw(e),0}})},e.ownedLifetimes?.forEach(e=>this.scope.manage(e)),this.module=e.module,this.memory=new B(this.module),this.ffi=e.ffi,this.rt=e.rt,this.callbacks=e.callbacks,this.scope.manage(this.rt),this.callbacks.setRuntimeCallbacks(this.rt.value,this.cToHostCallbacks),this.executePendingJobs=this.executePendingJobs.bind(this),C&&this.setDebugMode(!0)}get alive(){return this.scope.alive}dispose(){return this.scope.dispose()}newContext(e={}){let t=y(e.intrinsics),n=new P(e.contextPointer||this.ffi.QTS_NewContext(this.rt.value,t),void 0,e=>{this.contextMap.delete(e),this.callbacks.deleteContext(e),this.ffi.QTS_FreeContext(e)}),r=new Se({module:this.module,ctx:n,ffi:this.ffi,rt:this.rt,ownedLifetimes:e.ownedLifetimes,runtime:this,callbacks:this.callbacks});return this.contextMap.set(n.value,r),r}setModuleLoader(e,t){this.moduleLoader=e,this.moduleNormalizer=t,this.ffi.QTS_RuntimeEnableModuleLoader(this.rt.value,+!!this.moduleNormalizer)}removeModuleLoader(){this.moduleLoader=void 0,this.ffi.QTS_RuntimeDisableModuleLoader(this.rt.value)}hasPendingJob(){return!!this.ffi.QTS_IsJobPending(this.rt.value)}setInterruptHandler(e){let t=this.interruptHandler;this.interruptHandler=e,t||this.ffi.QTS_RuntimeEnableInterruptHandler(this.rt.value)}removeInterruptHandler(){this.interruptHandler&&=(this.ffi.QTS_RuntimeDisableInterruptHandler(this.rt.value),void 0)}executePendingJobs(e=-1){let t=this.memory.newMutablePointerArray(1),n=this.ffi.QTS_ExecutePendingJob(this.rt.value,e??-1,t.value.ptr),r=t.value.typedArray[0];if(t.dispose(),r===0)return this.ffi.QTS_FreeValuePointerRuntime(this.rt.value,n),R.success(0);let i=this.contextMap.get(r)??this.newContext({contextPointer:r}),a=i.getMemory(this.rt.value).heapValueHandle(n);if(i.typeof(a)===`number`){let e=i.getNumber(a);return a.dispose(),R.success(e)}{let e=Object.assign(a,{context:i});return R.fail(e,e=>i.unwrapResult(e))}}setMemoryLimit(e){if(e<0&&e!==-1)throw Error(`Cannot set memory limit to negative number. To unset, pass -1`);this.ffi.QTS_RuntimeSetMemoryLimit(this.rt.value,e)}computeMemoryUsage(){let e=this.getSystemContext().getMemory(this.rt.value);return e.heapValueHandle(this.ffi.QTS_RuntimeComputeMemoryUsage(this.rt.value,e.ctx.value))}dumpMemoryUsage(){return this.memory.consumeHeapCharPointer(this.ffi.QTS_RuntimeDumpMemoryUsage(this.rt.value))}setMaxStackSize(e){if(e<0)throw Error(`Cannot set memory limit to negative number. To unset, pass 0.`);this.ffi.QTS_RuntimeSetMaxStackSize(this.rt.value,e)}assertOwned(e){if(e.owner&&e.owner.rt!==this.rt)throw new oe(`Handle is not owned by this runtime: ${e.owner.rt.value} != ${this.rt.value}`)}setDebugMode(e){this._debugMode=e,this.ffi.DEBUG&&this.rt.alive&&this.ffi.QTS_SetDebugLogEnabled(this.rt.value,+!!e)}isDebugMode(){return this._debugMode}debugLog(...e){this._debugMode&&console.log(`quickjs-emscripten:`,...e)}[Symbol.for(`nodejs.util.inspect.custom`)](){return this.alive?`${this.constructor.name} { rt: ${this.rt.value} }`:`${this.constructor.name} { disposed }`}getSystemContext(){return this.context||=this.scope.manage(this.newContext()),this.context}},we=class{constructor(e){this.freeHostRef=e.freeHostRef,this.callFunction=e.callFunction,this.shouldInterrupt=e.shouldInterrupt,this.loadModuleSource=e.loadModuleSource,this.normalizeModule=e.normalizeModule}},Te=class{constructor(e){this.contextCallbacks=/* @__PURE__ */ new Map,this.runtimeCallbacks=/* @__PURE__ */ new Map,this.suspendedCount=0,this.cToHostCallbacks=new we({freeHostRef:(e,t,n)=>{let r=this.runtimeCallbacks.get(t);if(!r)throw Error(`QuickJSRuntime(rt = ${t}) not found when trying to free HostRef(id = ${n})`);r.freeHostRef(t,n)},callFunction:(e,t,n,r,i,a)=>this.handleAsyncify(e,()=>{try{let e=this.contextCallbacks.get(t);if(!e)throw Error(`QuickJSContext(ctx = ${t}) not found for C function call "${a}"`);return e.callFunction(t,n,r,i,a)}catch(e){return console.error(`[C to host error: returning null]`,e),0}}),shouldInterrupt:(e,t)=>this.handleAsyncify(e,()=>{try{let e=this.runtimeCallbacks.get(t);if(!e)throw Error(`QuickJSRuntime(rt = ${t}) not found for C interrupt`);return e.shouldInterrupt(t)}catch(e){return console.error(`[C to host interrupt: returning error]`,e),1}}),loadModuleSource:(e,t,n,r)=>this.handleAsyncify(e,()=>{try{let e=this.runtimeCallbacks.get(t);if(!e)throw Error(`QuickJSRuntime(rt = ${t}) not found for C module loader`);let i=e.loadModuleSource;if(!i)throw Error(`QuickJSRuntime(rt = ${t}) does not support module loading`);return i(t,n,r)}catch(e){return console.error(`[C to host module loader error: returning null]`,e),0}}),normalizeModule:(e,t,n,r,i)=>this.handleAsyncify(e,()=>{try{let e=this.runtimeCallbacks.get(t);if(!e)throw Error(`QuickJSRuntime(rt = ${t}) not found for C module loader`);let a=e.normalizeModule;if(!a)throw Error(`QuickJSRuntime(rt = ${t}) does not support module loading`);return a(t,n,r,i)}catch(e){return console.error(`[C to host module loader error: returning null]`,e),0}})}),this.module=e,this.module.callbacks=this.cToHostCallbacks}setRuntimeCallbacks(e,t){this.runtimeCallbacks.set(e,t)}deleteRuntime(e){this.runtimeCallbacks.delete(e)}setContextCallbacks(e,t){this.contextCallbacks.set(e,t)}deleteContext(e){this.contextCallbacks.delete(e)}handleAsyncify(e,t){if(e)return e.handleSleep(e=>{try{let n=t();if(!(n instanceof Promise)){u(`asyncify.handleSleep: not suspending:`,n),e(n);return}if(this.suspended)throw new E(`Already suspended at: ${this.suspended.stack}
Attempted to suspend at:`);this.suspended=new D(`(${this.suspendedCount++})`),u(`asyncify.handleSleep: suspending:`,this.suspended),n.then(t=>{this.suspended=void 0,u(`asyncify.handleSleep: resolved:`,t),e(t)},e=>{u(`asyncify.handleSleep: rejected:`,e),console.error(`QuickJS: cannot handle error in suspended function`,e),this.suspended=void 0})}catch(e){throw u(`asyncify.handleSleep: error:`,e),this.suspended=void 0,e}});let n=t();if(n instanceof Promise)throw Error(`Promise return value not supported in non-asyncify context.`);return n}},Ee=class{constructor(e,t){this.module=e,this.ffi=t,this.callbacks=new Te(e)}newRuntime(e={}){let t=new P(this.ffi.QTS_NewRuntime(),void 0,e=>{this.ffi.QTS_FreeRuntime(e),this.callbacks.deleteRuntime(e)}),n=new Ce({module:this.module,callbacks:this.callbacks,ffi:this.ffi,rt:t});return ne(n,e),e.moduleLoader&&n.setModuleLoader(e.moduleLoader),n}newContext(e={}){let t=this.newRuntime(),n=t.newContext({...e,ownedLifetimes:ee(t,e.ownedLifetimes)});return t.context=n,n}evalCode(e,t={}){return L.withScope(n=>{let r=n.manage(this.newContext());S(r.runtime,t);let i=r.evalCode(e,`eval.js`);if(t.memoryLimitBytes!==void 0&&r.runtime.setMemoryLimit(-1),i.error)throw r.dump(n.manage(i.error));return r.dump(n.manage(i.value))})}getWasmMemory(){let e=this.module.quickjsEmscriptenInit?.(()=>{})?.getWasmMemory?.();if(!e)throw Error(`Variant does not support getting WebAssembly.Memory`);return e}getFFI(){return this.ffi}}})),Oe=/* @__PURE__ */ n({QuickJSModuleCallbacks:()=>Te,QuickJSWASMModule:()=>Ee,applyBaseRuntimeOptions:()=>ne,applyModuleEvalRuntimeOptions:()=>S}),ke=t((()=>{De()}));De(),l();async function Ae(e){let t=je(await e),[n,r,{QuickJSWASMModule:i}]=await Promise.all([t.importModuleLoader().then(je),t.importFFI(),Promise.resolve().then(()=>(ke(),Oe)).then(je)]),a=await n();return a.type=`sync`,new i(a,new r(a))}function je(e){return e&&`default`in e&&e.default?e.default&&`default`in e.default&&e.default.default?e.default.default:e.default:e}var Me=/* @__PURE__ */ n({QuickJSFFI:()=>Ne}),Ne,Pe=t((()=>{Ne=class{constructor(e){this.module=e,this.DEBUG=!1,this.QTS_Throw=this.module.cwrap(`QTS_Throw`,`number`,[`number`,`number`]),this.QTS_NewError=this.module.cwrap(`QTS_NewError`,`number`,[`number`]),this.QTS_RuntimeSetMemoryLimit=this.module.cwrap(`QTS_RuntimeSetMemoryLimit`,null,[`number`,`number`]),this.QTS_RuntimeComputeMemoryUsage=this.module.cwrap(`QTS_RuntimeComputeMemoryUsage`,`number`,[`number`,`number`]),this.QTS_RuntimeDumpMemoryUsage=this.module.cwrap(`QTS_RuntimeDumpMemoryUsage`,`number`,[`number`]),this.QTS_RecoverableLeakCheck=this.module.cwrap(`QTS_RecoverableLeakCheck`,`number`,[]),this.QTS_BuildIsSanitizeLeak=this.module.cwrap(`QTS_BuildIsSanitizeLeak`,`number`,[]),this.QTS_RuntimeSetMaxStackSize=this.module.cwrap(`QTS_RuntimeSetMaxStackSize`,null,[`number`,`number`]),this.QTS_GetUndefined=this.module.cwrap(`QTS_GetUndefined`,`number`,[]),this.QTS_GetNull=this.module.cwrap(`QTS_GetNull`,`number`,[]),this.QTS_GetFalse=this.module.cwrap(`QTS_GetFalse`,`number`,[]),this.QTS_GetTrue=this.module.cwrap(`QTS_GetTrue`,`number`,[]),this.QTS_NewHostRef=this.module.cwrap(`QTS_NewHostRef`,`number`,[`number`,`number`]),this.QTS_GetHostRefId=this.module.cwrap(`QTS_GetHostRefId`,`number`,[`number`]),this.QTS_NewRuntime=this.module.cwrap(`QTS_NewRuntime`,`number`,[]),this.QTS_FreeRuntime=this.module.cwrap(`QTS_FreeRuntime`,null,[`number`]),this.QTS_NewContext=this.module.cwrap(`QTS_NewContext`,`number`,[`number`,`number`]),this.QTS_FreeContext=this.module.cwrap(`QTS_FreeContext`,null,[`number`]),this.QTS_FreeValuePointer=this.module.cwrap(`QTS_FreeValuePointer`,null,[`number`,`number`]),this.QTS_FreeValuePointerRuntime=this.module.cwrap(`QTS_FreeValuePointerRuntime`,null,[`number`,`number`]),this.QTS_FreeVoidPointer=this.module.cwrap(`QTS_FreeVoidPointer`,null,[`number`,`number`]),this.QTS_FreeCString=this.module.cwrap(`QTS_FreeCString`,null,[`number`,`number`]),this.QTS_DupValuePointer=this.module.cwrap(`QTS_DupValuePointer`,`number`,[`number`,`number`]),this.QTS_NewObject=this.module.cwrap(`QTS_NewObject`,`number`,[`number`]),this.QTS_NewObjectProto=this.module.cwrap(`QTS_NewObjectProto`,`number`,[`number`,`number`]),this.QTS_NewArray=this.module.cwrap(`QTS_NewArray`,`number`,[`number`]),this.QTS_NewArrayBuffer=this.module.cwrap(`QTS_NewArrayBuffer`,`number`,[`number`,`number`,`number`]),this.QTS_NewFloat64=this.module.cwrap(`QTS_NewFloat64`,`number`,[`number`,`number`]),this.QTS_GetFloat64=this.module.cwrap(`QTS_GetFloat64`,`number`,[`number`,`number`]),this.QTS_NewString=this.module.cwrap(`QTS_NewString`,`number`,[`number`,`number`]),this.QTS_GetString=this.module.cwrap(`QTS_GetString`,`number`,[`number`,`number`]),this.QTS_GetArrayBuffer=this.module.cwrap(`QTS_GetArrayBuffer`,`number`,[`number`,`number`]),this.QTS_GetArrayBufferLength=this.module.cwrap(`QTS_GetArrayBufferLength`,`number`,[`number`,`number`]),this.QTS_NewSymbol=this.module.cwrap(`QTS_NewSymbol`,`number`,[`number`,`number`,`number`]),this.QTS_GetSymbolDescriptionOrKey=this.module.cwrap(`QTS_GetSymbolDescriptionOrKey`,`number`,[`number`,`number`]),this.QTS_IsGlobalSymbol=this.module.cwrap(`QTS_IsGlobalSymbol`,`number`,[`number`,`number`]),this.QTS_IsJobPending=this.module.cwrap(`QTS_IsJobPending`,`number`,[`number`]),this.QTS_ExecutePendingJob=this.module.cwrap(`QTS_ExecutePendingJob`,`number`,[`number`,`number`,`number`]),this.QTS_GetProp=this.module.cwrap(`QTS_GetProp`,`number`,[`number`,`number`,`number`]),this.QTS_GetPropNumber=this.module.cwrap(`QTS_GetPropNumber`,`number`,[`number`,`number`,`number`]),this.QTS_SetProp=this.module.cwrap(`QTS_SetProp`,null,[`number`,`number`,`number`,`number`]),this.QTS_DefineProp=this.module.cwrap(`QTS_DefineProp`,null,[`number`,`number`,`number`,`number`,`number`,`number`,`boolean`,`boolean`,`boolean`]),this.QTS_GetOwnPropertyNames=this.module.cwrap(`QTS_GetOwnPropertyNames`,`number`,[`number`,`number`,`number`,`number`,`number`]),this.QTS_Call=this.module.cwrap(`QTS_Call`,`number`,[`number`,`number`,`number`,`number`,`number`]),this.QTS_ResolveException=this.module.cwrap(`QTS_ResolveException`,`number`,[`number`,`number`]),this.QTS_Dump=this.module.cwrap(`QTS_Dump`,`number`,[`number`,`number`]),this.QTS_Eval=this.module.cwrap(`QTS_Eval`,`number`,[`number`,`number`,`number`,`string`,`number`,`number`]),this.QTS_GetModuleNamespace=this.module.cwrap(`QTS_GetModuleNamespace`,`number`,[`number`,`number`]),this.QTS_Typeof=this.module.cwrap(`QTS_Typeof`,`number`,[`number`,`number`]),this.QTS_GetLength=this.module.cwrap(`QTS_GetLength`,`number`,[`number`,`number`,`number`]),this.QTS_IsEqual=this.module.cwrap(`QTS_IsEqual`,`number`,[`number`,`number`,`number`,`number`]),this.QTS_GetGlobalObject=this.module.cwrap(`QTS_GetGlobalObject`,`number`,[`number`]),this.QTS_NewPromiseCapability=this.module.cwrap(`QTS_NewPromiseCapability`,`number`,[`number`,`number`]),this.QTS_PromiseState=this.module.cwrap(`QTS_PromiseState`,`number`,[`number`,`number`]),this.QTS_PromiseResult=this.module.cwrap(`QTS_PromiseResult`,`number`,[`number`,`number`]),this.QTS_TestStringArg=this.module.cwrap(`QTS_TestStringArg`,null,[`string`]),this.QTS_GetDebugLogEnabled=this.module.cwrap(`QTS_GetDebugLogEnabled`,`number`,[`number`]),this.QTS_SetDebugLogEnabled=this.module.cwrap(`QTS_SetDebugLogEnabled`,null,[`number`,`number`]),this.QTS_BuildIsDebug=this.module.cwrap(`QTS_BuildIsDebug`,`number`,[]),this.QTS_BuildIsAsyncify=this.module.cwrap(`QTS_BuildIsAsyncify`,`number`,[]),this.QTS_NewFunction=this.module.cwrap(`QTS_NewFunction`,`number`,[`number`,`string`,`number`,`boolean`,`number`]),this.QTS_ArgvGetJSValueConstPointer=this.module.cwrap(`QTS_ArgvGetJSValueConstPointer`,`number`,[`number`,`number`]),this.QTS_RuntimeEnableInterruptHandler=this.module.cwrap(`QTS_RuntimeEnableInterruptHandler`,null,[`number`]),this.QTS_RuntimeDisableInterruptHandler=this.module.cwrap(`QTS_RuntimeDisableInterruptHandler`,null,[`number`]),this.QTS_RuntimeEnableModuleLoader=this.module.cwrap(`QTS_RuntimeEnableModuleLoader`,null,[`number`,`number`]),this.QTS_RuntimeDisableModuleLoader=this.module.cwrap(`QTS_RuntimeDisableModuleLoader`,null,[`number`]),this.QTS_bjson_encode=this.module.cwrap(`QTS_bjson_encode`,`number`,[`number`,`number`]),this.QTS_bjson_decode=this.module.cwrap(`QTS_bjson_decode`,`number`,[`number`,`number`])}}})),Fe=/* @__PURE__ */ n({default:()=>Ie});async function Ie(e={}){var t,n=e,r=!!globalThis.window,i=!!globalThis.WorkerGlobalScope;function a(e){e={log:e||function(){}};for(let t of a.Pa)t(e);return n.quickJSEmscriptenExtensions=e}a.Pa=[],n.quickjsEmscriptenInit=a,a.Pa.push(e=>{e.getWasmMemory=function(){return D}});var o=`./this.program`,s=self.location.href,c=``,l,u;if(r||i){try{c=new URL(`.`,s).href}catch{}i&&(u=e=>{var t=new XMLHttpRequest;return t.open(`GET`,e,!1),t.responseType=`arraybuffer`,t.send(null),new Uint8Array(t.response)}),l=async e=>{if(e=await fetch(e,{credentials:`same-origin`}),e.ok)return e.arrayBuffer();throw Error(e.status+` : `+e.url)}}var d=console.log.bind(console),f=console.error.bind(console),p,m=!1,h,g,_,v,y,b,x,ee=!1;function te(){var e=D.buffer;n.HEAP8=v=new Int8Array(e),new Int16Array(e),n.HEAPU8=y=new Uint8Array(e),new Uint16Array(e),b=new Int32Array(e),x=new Uint32Array(e),new Float32Array(e),new Float64Array(e),new BigInt64Array(e),new BigUint64Array(e)}function ne(e){throw n.onAbort?.(e),e=`Aborted(`+e+`)`,f(e),m=!0,e=new WebAssembly.RuntimeError(e+`. Build with -sASSERTIONS for more info.`),_?.(e),e}var S;async function re(e){if(!p)try{var t=await l(e);return new Uint8Array(t)}catch{}if(e==S&&p)e=new Uint8Array(p);else if(u)e=u(e);else throw`both async and sync fetching of the wasm failed`;return e}async function ie(e,t){try{var n=await re(e);return await WebAssembly.instantiate(n,t)}catch(e){f(`failed to asynchronously prepare wasm: ${e}`),ne(e)}}async function C(e){var t=S;if(!p)try{var n=fetch(t,{credentials:`same-origin`});return await WebAssembly.instantiateStreaming(n,e)}catch(e){f(`wasm streaming compile failed: ${e}`),f(`falling back to ArrayBuffer instantiation`)}return ie(t,e)}class ae{name=`ExitStatus`;constructor(e){this.message=`Program terminated with exit(${e})`,this.status=e}}var w=e=>{for(;0<e.length;)e.shift()(n)},oe=[],T=[],se=()=>{var e=n.preRun.shift();T.push(e)},E=!0,D,ce=new TextDecoder,le=(e,t,n,r)=>{if(n=t+n,r)return n;for(;e[t]&&!(t>=n);)++t;return t},O=(e,t,n)=>e?ce.decode(y.subarray(e,le(y,e,t,n))):``,k=0,ue=[0,31,60,91,121,152,182,213,244,274,305,335],de=[0,31,59,90,120,151,181,212,243,273,304,334],A={},j=e=>{if(!(e instanceof ae||e==`unwind`))throw e},M=e=>{throw h=e,E||0<k||(n.onExit?.(e),m=!0),new ae(e)},fe=e=>{if(!m)try{e()}catch(e){j(e)}finally{if(!(E||0<k))try{h=e=h,M(e)}catch(e){j(e)}}},N=(e,t,n)=>{var r=y;if(!(0<n))return 0;var i=t;n=t+n-1;for(var a=0;a<e.length;++a){var o=e.codePointAt(a);if(127>=o){if(t>=n)break;r[t++]=o}else if(2047>=o){if(t+1>=n)break;r[t++]=192|o>>6,r[t++]=128|o&63}else if(65535>=o){if(t+2>=n)break;r[t++]=224|o>>12,r[t++]=128|o>>6&63,r[t++]=128|o&63}else{if(t+3>=n)break;r[t++]=240|o>>18,r[t++]=128|o>>12&63,r[t++]=128|o>>6&63,r[t++]=128|o&63,a++}}return r[t]=0,t-i},P={},F=()=>{if(!I){var e={USER:`web_user`,LOGNAME:`web_user`,PATH:`/`,PWD:`/`,HOME:`/home/web_user`,LANG:(globalThis.navigator?.language??`C`).replace(`-`,`_`)+`.UTF-8`,_:o||`./this.program`},t;for(t in P)P[t]===void 0?delete e[t]:e[t]=P[t];var n=[];for(t in e)n.push(`${t}=${e[t]}`);I=n}return I},I,L=e=>{for(var t=0,n=0;n<e.length;++n){var r=e.charCodeAt(n);127>=r?t++:2047>=r?t+=2:55296<=r&&57343>=r?(t+=4,++n):t+=3}return t},pe=[null,[],[]],me=(e,t,r,i)=>{var a={string:e=>{var t=0;if(e!=null&&e!==0){t=L(e)+1;var n=z(t);N(e,n,t),t=n}return t},array:e=>{var t=z(e.length);return v.set(e,t),t}};e=n[`_`+e];var o=[],s=0;if(i)for(var c=0;c<i.length;c++){var l=a[r[c]];l?(s===0&&(s=B()),o[c]=l(i[c])):o[c]=i[c]}return r=e(...o),r=function(e){return s!==0&&R(s),t===`string`?O(e):t===`boolean`?!!e:e}(r)};if(D=n.wasmMemory?n.wasmMemory:new WebAssembly.Memory({initial:(n.INITIAL_MEMORY||16777216)/65536,maximum:32768}),te(),n.noExitRuntime&&(E=n.noExitRuntime),n.print&&(d=n.print),n.printErr&&(f=n.printErr),n.wasmBinary&&(p=n.wasmBinary),n.thisProgram&&(o=n.thisProgram),n.preInit)for(typeof n.preInit==`function`&&(n.preInit=[n.preInit]);0<n.preInit.length;)n.preInit.shift()();n.cwrap=(e,t,r,i)=>{var a=!r||r.every(e=>e===`number`||e===`boolean`);return t!==`string`&&a&&!i?n[`_`+e]:(...n)=>me(e,t,r,n)},n.UTF8ToString=O,n.stringToUTF8=(e,t,n)=>N(e,t,n),n.lengthBytesUTF8=L;var he,R,z,B,ge={b:(e,t,n,r)=>ne(`Assertion failed: ${O(e)}, at: `+[t?O(t):`unknown filename`,n,r?O(r):`unknown function`]),q:()=>ne(``),l:()=>{E=!1,k=0},m:function(e,t){e=-0x20000000000000>e||0x20000000000000<e?NaN:Number(e),e=/* @__PURE__ */ new Date(1e3*e),b[t>>2]=e.getSeconds(),b[t+4>>2]=e.getMinutes(),b[t+8>>2]=e.getHours(),b[t+12>>2]=e.getDate(),b[t+16>>2]=e.getMonth(),b[t+20>>2]=e.getFullYear()-1900,b[t+24>>2]=e.getDay();var n=e.getFullYear();b[t+28>>2]=(n%4!=0||n%100==0&&n%400!=0?de:ue)[e.getMonth()]+e.getDate()-1|0,b[t+36>>2]=-(60*e.getTimezoneOffset()),n=new Date(e.getFullYear(),6,1).getTimezoneOffset();var r=new Date(e.getFullYear(),0,1).getTimezoneOffset();b[t+32>>2]=(n!=r&&e.getTimezoneOffset()==Math.min(r,n))|0},j:(e,t)=>(A[e]&&(clearTimeout(A[e].id),delete A[e]),t&&(A[e]={id:setTimeout(()=>{delete A[e],fe(()=>he(e,performance.now()))},t),Qa:t}),0),n:(e,t,n,r)=>{var i=(/* @__PURE__ */ new Date()).getFullYear(),a=new Date(i,0,1).getTimezoneOffset();i=new Date(i,6,1).getTimezoneOffset(),x[e>>2]=60*Math.max(a,i),b[t>>2]=Number(a!=i),t=e=>{var t=Math.abs(e);return`UTC${0<=e?`-`:`+`}${String(Math.floor(t/60)).padStart(2,`0`)}${String(t%60).padStart(2,`0`)}`},e=t(a),t=t(i),i<a?(N(e,n,17),N(t,r,17)):(N(e,r,17),N(t,n,17))},p:()=>Date.now(),k:e=>{var t=y.length;if(e>>>=0,0x80000000<e)return!1;for(var n=1;4>=n;n*=2){var r=t*(1+.2/n);r=Math.min(r,e+0x6000000);e:{r=(Math.min(0x80000000,65536*Math.ceil(Math.max(e,r)/65536))-D.buffer.byteLength+65535)/65536|0;try{D.grow(r),te();var i=1;break e}catch{}i=void 0}if(i)return!0}return!1},e:(e,t)=>{var n=0,r=0,i;for(i of F()){var a=t+n;x[e+r>>2]=a,n+=N(i,a,1/0)+1,r+=4}return 0},f:(e,t)=>{var n=F();x[e>>2]=n.length,e=0;for(var r of n)e+=L(r)+1;return x[t>>2]=e,0},d:()=>52,o:function(){return 70},c:(e,t,n,r)=>{for(var i=0,a=0;a<n;a++){var o=x[t>>2],s=x[t+4>>2];t+=8;for(var c=0;c<s;c++){var l=e,u=y[o+c],p=pe[l];u===0||u===10?(l=l===1?d:f,u=le(p,0),u=ce.decode(p.buffer?p.subarray(0,u):new Uint8Array(p.slice(0,u))),l(u),p.length=0):p.push(u)}i+=s}return x[r>>2]=i,0},a:D,r:M,s:function(e,t,r,i,a){return n.callbacks.callFunction(void 0,e,t,r,i,a)},i:function(e){return n.callbacks.shouldInterrupt(void 0,e)},h:function(e,t,r){return r=O(r),n.callbacks.loadModuleSource(void 0,e,t,r)},g:function(e,t,r,i){return r=O(r),i=O(i),n.callbacks.normalizeModule(void 0,e,t,r,i)},t:function(e,t){n.callbacks.freeHostRef(void 0,e,t)}},V=await async function(){function e(e){return e=V=e.exports,n._malloc=e.v,n._QTS_Throw=e.w,n._QTS_NewError=e.x,n._QTS_RuntimeSetMemoryLimit=e.y,n._QTS_RuntimeComputeMemoryUsage=e.z,n._QTS_RuntimeDumpMemoryUsage=e.A,n._QTS_RecoverableLeakCheck=e.B,n._QTS_BuildIsSanitizeLeak=e.C,n._QTS_RuntimeSetMaxStackSize=e.D,n._QTS_GetUndefined=e.E,n._QTS_GetNull=e.F,n._QTS_GetFalse=e.G,n._QTS_GetTrue=e.H,n._QTS_NewHostRef=e.I,n._QTS_GetHostRefId=e.J,n._QTS_NewRuntime=e.K,n._QTS_FreeRuntime=e.L,n._free=e.M,n._QTS_NewContext=e.N,n._QTS_FreeContext=e.O,n._QTS_FreeValuePointer=e.P,n._QTS_FreeValuePointerRuntime=e.Q,n._QTS_FreeVoidPointer=e.R,n._QTS_FreeCString=e.S,n._QTS_DupValuePointer=e.T,n._QTS_NewObject=e.U,n._QTS_NewObjectProto=e.V,n._QTS_NewArray=e.W,n._QTS_NewArrayBuffer=e.X,n._QTS_NewFloat64=e.Y,n._QTS_GetFloat64=e.Z,n._QTS_NewString=e._,n._QTS_GetString=e.$,n._QTS_GetArrayBuffer=e.aa,n._QTS_GetArrayBufferLength=e.ba,n._QTS_NewSymbol=e.ca,n._QTS_GetSymbolDescriptionOrKey=e.da,n._QTS_IsGlobalSymbol=e.ea,n._QTS_IsJobPending=e.fa,n._QTS_ExecutePendingJob=e.ga,n._QTS_GetProp=e.ha,n._QTS_GetPropNumber=e.ia,n._QTS_SetProp=e.ja,n._QTS_DefineProp=e.ka,n._QTS_GetOwnPropertyNames=e.la,n._QTS_Call=e.ma,n._QTS_ResolveException=e.na,n._QTS_Dump=e.oa,n._QTS_Eval=e.pa,n._QTS_GetModuleNamespace=e.qa,n._QTS_Typeof=e.ra,n._QTS_GetLength=e.sa,n._QTS_IsEqual=e.ta,n._QTS_GetGlobalObject=e.ua,n._QTS_NewPromiseCapability=e.va,n._QTS_PromiseState=e.wa,n._QTS_PromiseResult=e.xa,n._QTS_TestStringArg=e.ya,n._QTS_GetDebugLogEnabled=e.za,n._QTS_SetDebugLogEnabled=e.Aa,n._QTS_BuildIsDebug=e.Ba,n._QTS_BuildIsAsyncify=e.Ca,n._QTS_NewFunction=e.Da,n._QTS_ArgvGetJSValueConstPointer=e.Ea,n._QTS_RuntimeEnableInterruptHandler=e.Fa,n._QTS_RuntimeDisableInterruptHandler=e.Ga,n._QTS_RuntimeEnableModuleLoader=e.Ha,n._QTS_RuntimeDisableModuleLoader=e.Ia,n._QTS_bjson_encode=e.Ja,n._QTS_bjson_decode=e.Ka,he=e.La,R=e.Ma,z=e.Na,B=e.Oa,V}var t={a:ge};return n.instantiateWasm?new Promise(r=>{n.instantiateWasm(t,(t,n)=>{r(e(t,n))})}):(S??=n.locateFile?n.locateFile?n.locateFile(`emscripten-module.wasm`,c):c+`emscripten-module.wasm`:new URL(`/assets/emscripten-module-uFzwHH0Y.wasm`,``+self.location.href).href,e((await C(t)).instance))}();return(function(){function e(){if(n.calledRun=!0,!m){if(ee=!0,V.u(),g?.(n),n.onRuntimeInitialized?.(),n.postRun)for(typeof n.postRun==`function`&&(n.postRun=[n.postRun]);n.postRun.length;){var e=n.postRun.shift();oe.push(e)}w(oe)}}if(n.preRun)for(typeof n.preRun==`function`&&(n.preRun=[n.preRun]);n.preRun.length;)se();w(T),n.setStatus?(n.setStatus(`Running...`),setTimeout(()=>{setTimeout(()=>n.setStatus(``),1),e()},1)):e()})(),t=ee?n:new Promise((e,t)=>{g=e,_=t}),t}var Le=t((()=>{})),Re={type:`sync`,importFFI:()=>Promise.resolve().then(()=>(Pe(),Me)).then(e=>e.QuickJSFFI),importModuleLoader:()=>Promise.resolve().then(()=>(Le(),Fe)).then(e=>e.default)};async function ze(e=Re){return Ae(e)}let Be=String.raw`
(function (payload) {
  
  
  var _eval = eval;
  var _JSON = JSON;
  var _stringify = _JSON.stringify;
  var _parse = _JSON.parse;
  var _Promise = Promise;
  var _Object = Object;
  var _Array = Array;
  var _String = String;
  var _Number = Number;
  var _Boolean = Boolean;
  var _Math = Math;
  var _RegExp = RegExp;
  var _Error = Error;
  var _TypeError = TypeError;
  var _Proxy = typeof Proxy === 'function' ? Proxy : null;
  var _Symbol = typeof Symbol === 'function' ? Symbol : null;
  var _Map = typeof Map === 'function' ? Map : null;
  var _Set = typeof Set === 'function' ? Set : null;

  var limits = payload.limits;
  var MAX_STRING = limits.maxOutputChars > 0 ? _Math.min(65536, _Math.max(1024, limits.maxOutputChars)) : 1024;
  var MAX_ERRORS = 40;
  var MAX_ERROR_CHARS = 300;
  var MAX_LIST = 5000;

  function capString(value, limit) {
    var s = _String(value);
    var n = typeof limit === 'number' ? limit : MAX_STRING;
    if (s.length > n) return s.slice(0, n);
    return s;
  }
  function replaceLoneSurrogates(s) {
    
    return s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');
  }
  function cleanString(value, limit) {
    return replaceLoneSurrogates(capString(value, limit));
  }
  function hasOwn(obj, key) { return _Object.prototype.hasOwnProperty.call(obj, key); }
  function keysOf(obj) { return _Object.keys(obj); }
  function arrayLikeToArray(v) {
    if (!v) return [];
    if (_Array.isArray(v)) return v.slice();
    var out = [];
    var n = _Number(v.length);
    if (isFinite(n) && n >= 0) { for (var i = 0; i < n && i < MAX_LIST; i++) out.push(v[i]); return out; }
    return [];
  }

  function errorToString(err) {
    try {
      if (err == null) return _String(err);
      var name = '';
      var message = '';
      if (typeof err === 'string') return cleanString(err, MAX_ERROR_CHARS);
      
      if (hasOwn(err, 'name') || typeof err.name === 'string') name = _String(err.name || '');
      if (hasOwn(err, 'message') || typeof err.message === 'string') message = _String(err.message || '');
      var text = name && message ? name + ': ' + message : (message || name || _String(err));
      text = text.replace(/[\r\n]+/g, ' ');
      return cleanString(text, MAX_ERROR_CHARS);
    } catch (e) { return 'Error: <unprintable exception>'; }
  }
  function isResourceError(err) {
    var s = errorToString(err).toLowerCase();
    return s.indexOf('interrupted') >= 0 || s.indexOf('out of memory') >= 0 || s.indexOf('stack overflow') >= 0 || s.indexOf('allocation') >= 0;
  }

  
  var elementSpecs = payload.elements || [];
  var allElements = [];
  var elementsByKey = Object.create(null);
  var elementsById = Object.create(null);
  var handlersByKey = Object.create(null);

  var styleNameCache = Object.create(null);
  function stylePropertyName(name) {
    var n = _String(name).trim();
    if (!n) return '';
    if (n.charAt(0) === '-') return n; 
    var cached = styleNameCache[n];
    if (cached) return cached;
    var out = n.replace(/-([a-z])/g, function (_, c) { return c.toUpperCase(); });
    styleNameCache[n] = out;
    return out;
  }
  function parseStyle(text) {
    var out = Object.create(null);
    var src = _String(text || '');
    var start = 0;
    var depth = 0;
    
    for (var i = 0; i <= src.length; i++) {
      var ch = i < src.length ? src.charAt(i) : ';';
      if (ch === '(') depth++;
      else if (ch === ')') depth = _Math.max(0, depth - 1);
      if (ch === ';' && depth === 0) {
        var part = src.slice(start, i);
        start = i + 1;
        var colon = part.indexOf(':');
        if (colon < 0) continue;
        var pname = part.slice(0, colon).trim().toLowerCase();
        var pval = part.slice(colon + 1).trim();
        if (!pname || pname.length > 128 || pval.length > 2048) continue;
        out[stylePropertyName(pname)] = cleanString(pval, 2048);
      }
    }
    return out;
  }
  function cloneStyle(style) {
    var out = {};
    var ks = keysOf(style);
    for (var i = 0; i < ks.length; i++) out[ks[i]] = style[ks[i]];
    return out;
  }
  function formatStyle(style) {
    var parts = [];
    var ks = keysOf(style);
    for (var i = 0; i < ks.length; i++) {
      var k = ks[i];
      var v = style[k];
      if (v === '' || v == null) continue;
      var css = k.charAt(0) === '-' ? k : k.replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); });
      parts.push(css + ': ' + v);
    }
    return parts.join('; ');
  }

  function datasetKey(name) { 
    return _String(name).slice(5).replace(/-([a-z0-9])/gi, function (_, c) { return c.toUpperCase(); });
  }
  function datasetAttr(key) { 
    return 'data-' + _String(key).replace(/[A-Z]/g, function (c) { return '-' + c.toLowerCase(); });
  }

  function attrName(name) { return _String(name || '').toLowerCase(); }
  function readAttr(el, name) {
    var n = attrName(name);
    if (n === 'style' && el && el._styleTarget) { var st = formatStyle(el._styleTarget); return st || null; }
    var a = el._a;
    return hasOwn(a, n) ? a[n] : null;
  }

  function isOptionElement(el) { return el && el._tag === 'option'; }
  function isSelectElement(el) { return el && el._tag === 'select'; }
  function isInputElement(el) { return el && el._tag === 'input'; }
  function isTextAreaElement(el) { return el && el._tag === 'textarea'; }
  function isButtonElement(el) { return el && el._tag === 'button'; }
  function isControlElement(el) {
    return isInputElement(el) || isTextAreaElement(el) || isSelectElement(el) || isButtonElement(el);
  }
  function inputType(el) {
    if (isInputElement(el)) {
      var t = readAttr(el, 'type');
      return t ? _String(t).trim().toLowerCase() : 'text';
    }
    if (isButtonElement(el)) {
      var bt = readAttr(el, 'type');
      return bt ? _String(bt).trim().toLowerCase() : 'submit';
    }
    return '';
  }
  function hasAttr(el, name) { return readAttr(el, name) !== null; }

  function formOwner(el) {
    if (!isControlElement(el)) {
      
    }
    var formAttr = readAttr(el, 'form');
    if (formAttr) {
      var byId = elementsById[formAttr];
      if (byId && byId._tag === 'form') return byId;
      return null;
    }
    var p = el._parent;
    while (p) { if (p._tag === 'form') return p; p = p._parent; }
    return null;
  }

  function descendants(root, pred, out) {
    out = out || [];
    if (!root) return out;
    var ch = root._children;
    for (var i = 0; i < ch.length; i++) {
      var c = ch[i];
      if (pred(c)) out.push(c);
      descendants(c, pred, out);
    }
    return out;
  }
  function allDescendants(root) { return descendants(root, function () { return true; }, []); }

  function optionList(select) {
    if (!isSelectElement(select)) return [];
    return descendants(select, isOptionElement, []);
  }
  function optionDisabled(option) {
    if (hasAttr(option, 'disabled')) return true;
    var p = option._parent;
    while (p && p !== option._parent) { } 
    p = option._parent;
    while (p && !isSelectElement(p)) {
      if (p._tag === 'optgroup' && hasAttr(p, 'disabled')) return true;
      p = p._parent;
    }
    return false;
  }
  function selectedOptions(select) {
    var opts = optionList(select);
    var out = [];
    for (var i = 0; i < opts.length; i++) if (opts[i]._selected) out.push(opts[i]);
    return out;
  }
  function selectValue(select) {
    var sels = selectedOptions(select);
    if (!sels.length) return select._multiple ? [] : '';
    if (select._multiple) {
      var vals = [];
      for (var i = 0; i < sels.length; i++) vals.push(optionValue(sels[i]));
      return vals;
    }
    return optionValue(sels[0]);
  }
  function optionValue(option) {
    var v = readAttr(option, 'value');
    return v === null ? _String(option._text || '') : v;
  }
  function selectIndex(select) {
    var opts = optionList(select);
    for (var i = 0; i < opts.length; i++) if (opts[i]._selected) return i;
    return -1;
  }

  function markDirty(el) {
    var d = currentDispatch;
    if (!d || !el) return;
    if (el._baseD !== d) {
      el._baseD = d;
      el._base = snapshotElement(el);
    }
    if (d.dirtyList.indexOf(el) < 0 && d.dirtyList.length < MAX_LIST) d.dirtyList.push(el);
  }

  function snapshotElement(el) {
    return {
      text: getText(el),
      innerHTML: el._innerHTML,
      className: readAttr(el, 'class') || '',
      hidden: hasAttr(el, 'hidden'),
      style: cloneStyle(el._styleTarget),
      value: isControlElement(el) ? controlValue(el) : undefined,
      checked: isCheckable(el) ? !!el._checked : undefined,
      disabled: isControlElement(el) ? !!el._disabled : undefined,
      customValidity: isControlElement(el) ? el._customValidity : undefined
    };
  }

  function isCheckable(el) { return isInputElement(el) && (inputType(el) === 'checkbox' || inputType(el) === 'radio'); }

  function controlValue(el) {
    if (isSelectElement(el)) return selectValue(el);
    return el._value;
  }

  function getText(el) {
    if (el._textSet) return el._text;
    
    var chunks = [];
    if (el._text) chunks.push(el._text);
    var ch = el._children || [];
    for (var i = 0; i < ch.length; i++) { var t = getText(ch[i]); if (t) chunks.push(t); }
    return chunks.join('');
  }

  function setText(el, value) {
    markDirty(el);
    el._text = cleanString(value == null ? '' : _String(value), MAX_STRING);
    el._textSet = true;
    
    
    if (el._children && el._children.length) {
      for (var i = 0; i < el._children.length; i++) { el._children[i]._parent = null; }
      el._children = [];
    }
  }

  
  var selectorCache = Object.create(null);
  var selectorCacheKeys = [];
  function splitSelectorList(src) {
    var out = [];
    var start = 0, paren = 0, bracket = 0, quote = '';
    for (var i = 0; i < src.length; i++) {
      var c = src.charAt(i);
      if (quote) { if (c === quote) quote = ''; continue; }
      if (c === '"' || c === "'") { quote = c; continue; }
      if (c === '(') paren++;
      else if (c === ')') paren = _Math.max(0, paren - 1);
      else if (c === '[') bracket++;
      else if (c === ']') bracket = _Math.max(0, bracket - 1);
      else if (c === ',' && paren === 0 && bracket === 0) { out.push(src.slice(start, i)); start = i + 1; }
    }
    out.push(src.slice(start));
    return out;
  }

  function parseCompound(src) {
    var comp = { tag: null, id: null, classes: [], attrs: [], pseudos: [] };
    var i = 0, n = src.length;
    
    var m = /^([a-zA-Z][a-zA-Z0-9_-]*|\*)/.exec(src);
    if (m) { comp.tag = m[1].toLowerCase(); i = m[0].length; }
    while (i < n) {
      var c = src.charAt(i);
      if (c === '#') {
        var mi = /^#([a-zA-Z0-9_-]+)/.exec(src.slice(i)); if (!mi) return null;
        comp.id = mi[1]; i += mi[0].length; continue;
      }
      if (c === '.') {
        var mc = /^\.([a-zA-Z0-9_-]+)/.exec(src.slice(i)); if (!mc) return null;
        comp.classes.push(mc[1]); i += mc[0].length; continue;
      }
      if (c === '[') {
        var end = findAttributeEnd(src, i); if (end < 0) return null;
        var body = src.slice(i + 1, end).trim();
        var am = /^([a-zA-Z_][a-zA-Z0-9_:.-]*)(?:\s*([~|^$*]?=)\s*(?:'([^']*)'|"([^"]*)"|([^\s]+)))?(?:\s*(i))?$/i.exec(body);
        if (!am) return null;
        comp.attrs.push({ name: am[1].toLowerCase(), op: am[2] || null, value: am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : (am[5] !== undefined ? am[5] : null)), ci: !!am[6] });
        i = end + 1; continue;
      }
      if (c === ':') {
        if (src.charAt(i + 1) === ':') { 
          var pe = /^::[a-zA-Z-]+/.exec(src.slice(i)); if (!pe) return null; i += pe[0].length; continue;
        }
        var mp = /^:([a-zA-Z-]+)(?:\(([^()]*(?:\([^()]*\)[^()]*)*)\))?/.exec(src.slice(i)); if (!mp) return null;
        comp.pseudos.push({ name: mp[1].toLowerCase(), arg: mp[2] !== undefined ? mp[2].trim() : null });
        i += mp[0].length; continue;
      }
      return null; 
    }
    return comp;
  }
  function findAttributeEnd(src, start) {
    var quote = '';
    for (var i = start + 1; i < src.length; i++) {
      var c = src.charAt(i);
      if (quote) { if (c === quote) quote = ''; continue; }
      if (c === '"' || c === "'") { quote = c; continue; }
      if (c === ']') return i;
    }
    return -1;
  }

  function parseSelector(src) {
    src = _String(src || '').trim();
    if (!src || src.length > 1024) return null;
    if (hasOwn(selectorCache, src)) return selectorCache[src];
    var parts = [];
    var i = 0, n = src.length;
    var expectCompound = true;
    while (i < n) {
      
      var ws = false;
      while (i < n && /\s/.test(src.charAt(i))) { ws = true; i++; }
      if (i >= n) break;
      var combinator = null;
      var c = src.charAt(i);
      if (c === '>' || c === '+' || c === '~') { combinator = c; i++; while (i < n && /\s/.test(src.charAt(i))) i++; }
      else if (parts.length && ws) combinator = ' ';
      if (expectCompound && combinator) return cacheSelector(src, null);
      
      var start = i, quote = '', paren = 0, bracket = 0;
      while (i < n) {
        c = src.charAt(i);
        if (quote) { if (c === quote) quote = ''; i++; continue; }
        if (c === '"' || c === "'") { quote = c; i++; continue; }
        if (c === '(') { paren++; i++; continue; }
        if (c === ')') { paren--; i++; continue; }
        if (c === '[') { bracket++; i++; continue; }
        if (c === ']') { bracket--; i++; continue; }
        if (paren === 0 && bracket === 0 && (/\s/.test(c) || c === '>' || c === '+' || c === '~')) break;
        i++;
      }
      var compText = src.slice(start, i);
      if (!compText) return cacheSelector(src, null);
      var comp = parseCompound(compText);
      if (!comp) return cacheSelector(src, null);
      if (parts.length) parts.push({ combinator: combinator || ' ', compound: comp });
      else parts.push({ combinator: null, compound: comp });
      expectCompound = false;
    }
    if (!parts.length) return cacheSelector(src, null);
    return cacheSelector(src, parts);
  }
  function cacheSelector(src, parts) {
    if (selectorCacheKeys.length > 64) { var old = selectorCacheKeys.shift(); delete selectorCache[old]; }
    if (!hasOwn(selectorCache, src)) selectorCacheKeys.push(src);
    selectorCache[src] = parts;
    return parts;
  }
  function parseSelectorList(src) {
    var list = splitSelectorList(_String(src || ''));
    var out = [];
    for (var i = 0; i < list.length && i < 32; i++) {
      var p = parseSelector(list[i].trim());
      if (p) out.push(p);
    }
    return out;
  }

  function classTokens(el) {
    var c = readAttr(el, 'class') || '';
    var parts = c.split(/\s+/);
    var out = [];
    for (var i = 0; i < parts.length; i++) if (parts[i]) out.push(parts[i]);
    return out;
  }
  function elementChildren(el) { return el && el._children ? el._children : []; }
  function previousElementSibling(el) {
    var p = el._parent; if (!p) return null;
    var ch = p._children; var idx = ch.indexOf(el);
    for (var i = idx - 1; i >= 0; i--) if (ch[i]._tag) return ch[i];
    return null;
  }
  function nthChildIndex(el) {
    var p = el._parent; if (!p) return 1;
    return p._children.indexOf(el) + 1;
  }
  function parseNth(arg) {
    if (!arg) return null;
    arg = arg.replace(/\s+/g, '').toLowerCase();
    if (arg === 'odd') return { a: 2, b: 1 };
    if (arg === 'even') return { a: 2, b: 0 };
    var m = /^([+-]?\d*)n([+-]\d+)?$/.exec(arg);
    if (m) { var a = m[1] === '' || m[1] === '+' ? 1 : (m[1] === '-' ? -1 : _Number(m[1])); return { a: a, b: m[2] ? _Number(m[2]) : 0 }; }
    if (/^[+-]?\d+$/.test(arg)) return { a: 0, b: _Number(arg) };
    return null;
  }
  function matchesNth(index, nth) {
    if (!nth) return false;
    if (nth.a === 0) return index === nth.b;
    var diff = index - nth.b;
    return diff % nth.a === 0 && diff / nth.a >= 0;
  }

  function attrValueForSelector(el, name) {
    if (name === 'class') return readAttr(el, 'class');
    if (name === 'id') return readAttr(el, 'id');
    if (name === 'checked') return isCheckable(el) && el._checked ? '' : null;
    if (name === 'disabled') return el._disabled ? '' : null;
    if (name === 'selected') return isOptionElement(el) && el._selected ? '' : null;
    return readAttr(el, name);
  }

  function matchesCompound(el, comp) {
    if (comp.tag && comp.tag !== '*' && el._tag !== comp.tag) return false;
    if (comp.id !== null && (readAttr(el, 'id') || '') !== comp.id) return false;
    if (comp.classes.length) {
      var cls = classTokens(el);
      for (var i = 0; i < comp.classes.length; i++) if (cls.indexOf(comp.classes[i]) < 0) return false;
    }
    for (var ai = 0; ai < comp.attrs.length; ai++) {
      var a = comp.attrs[ai];
      var actual = attrValueForSelector(el, a.name);
      if (a.op === null) { if (actual === null) return false; continue; }
      if (actual === null) return false;
      var av = _String(actual), bv = _String(a.value == null ? '' : a.value);
      if (a.ci) { av = av.toLowerCase(); bv = bv.toLowerCase(); }
      var ok = false;
      if (a.op === '=') ok = av === bv;
      else if (a.op === '~=') ok = (' ' + av.split(/\s+/).join(' ') + ' ').indexOf(' ' + bv + ' ') >= 0;
      else if (a.op === '|=') ok = av === bv || av.slice(0, bv.length + 1) === bv + '-';
      else if (a.op === '^=') ok = av.slice(0, bv.length) === bv;
      else if (a.op === '$=') ok = bv.length === 0 || av.slice(-bv.length) === bv;
      else if (a.op === '*=') ok = av.indexOf(bv) >= 0;
      if (!ok) return false;
    }
    for (var pi = 0; pi < comp.pseudos.length; pi++) {
      var ps = comp.pseudos[pi];
      var pn = ps.name;
      if (pn === 'first-child') { if (nthChildIndex(el) !== 1) return false; }
      else if (pn === 'last-child') { var p = el._parent; if (!p || p._children.indexOf(el) !== p._children.length - 1) return false; }
      else if (pn === 'only-child') { var p2 = el._parent; if (!p2 || p2._children.length !== 1) return false; }
      else if (pn === 'nth-child') { if (!matchesNth(nthChildIndex(el), parseNth(ps.arg))) return false; }
      else if (pn === 'checked') { if (!(isCheckable(el) && el._checked) && !(isOptionElement(el) && el._selected)) return false; }
      else if (pn === 'disabled') { if (!el._disabled && !(isOptionElement(el) && optionDisabled(el))) return false; }
      else if (pn === 'enabled') { if (el._disabled || !isControlElement(el)) return false; }
      else if (pn === 'required') { if (!hasAttr(el, 'required')) return false; }
      else if (pn === 'optional') { if (hasAttr(el, 'required')) return false; }
      else if (pn === 'read-only') { if (!hasAttr(el, 'readonly') && isControlElement(el)) return false; }
      else if (pn === 'read-write') { if (hasAttr(el, 'readonly') || !isControlElement(el)) return false; }
      else if (pn === 'valid' || pn === 'invalid') {
        if (!isControlElement(el)) return false;
        var vv = computeValidity(el, true).valid;
        if ((pn === 'valid') !== vv) return false;
      } else if (pn === 'not') {
        var inner = parseCompound(ps.arg || '');
        if (inner && matchesCompound(el, inner)) return false;
      } else if (pn === 'is' || pn === 'where') {
        var found = false; var ss = splitSelectorList(ps.arg || '');
        for (var si = 0; si < ss.length; si++) { var ip = parseSelector(ss[si].trim()); if (ip && matchesParts(el, ip, ip.length - 1)) { found = true; break; } }
        if (!found) return false;
      } else {
        
        return false;
      }
    }
    return true;
  }

  function matchesParts(el, parts, index) {
    if (index < 0) return true;
    if (!matchesCompound(el, parts[index].compound)) return false;
    if (index === 0) return true;
    var comb = parts[index].combinator;
    if (comb === ' ') {
      var p = el._parent;
      while (p) { if (matchesParts(p, parts, index - 1)) return true; p = p._parent; }
      return false;
    }
    if (comb === '>') { return el._parent ? matchesParts(el._parent, parts, index - 1) : false; }
    if (comb === '+' || comb === '~') {
      var prev = previousElementSibling(el);
      if (comb === '+') return prev ? matchesParts(prev, parts, index - 1) : false;
      while (prev) { if (matchesParts(prev, parts, index - 1)) return true; prev = previousElementSibling(prev); }
      return false;
    }
    return false;
  }

  function matchesSelectorList(el, src) {
    var list = parseSelectorList(src);
    for (var i = 0; i < list.length; i++) if (matchesParts(el, list[i], list[i].length - 1)) return true;
    return false;
  }
  function queryWithin(root, src, firstOnly) {
    var list = parseSelectorList(src);
    if (!list.length) return firstOnly ? null : [];
    var out = [];
    
    for (var i = 0; i < allElements.length; i++) {
      var el = allElements[i];
      if (root && !isDescendantOf(el, root)) continue;
      var matched = false;
      for (var li = 0; li < list.length; li++) if (matchesParts(el, list[li], list[li].length - 1)) { matched = true; break; }
      if (matched) { if (firstOnly) return el; out.push(el); }
    }
    return firstOnly ? null : out;
  }
  function isDescendantOf(el, root) { var p = el._parent; while (p) { if (p === root) return true; p = p._parent; } return false; }

  
  var documentFacade = null;

  function resetRadioGroup(radio, skipMark) {
    if (!isInputElement(radio) || inputType(radio) !== 'radio' || !radio._checked) return;
    var owner = formOwner(radio); var name = readAttr(radio, 'name'); if (!name) return;
    for (var i = 0; i < allElements.length; i++) {
      var other = allElements[i];
      if (other === radio || !isInputElement(other) || inputType(other) !== 'radio') continue;
      if (readAttr(other, 'name') !== name) continue;
      if (formOwner(other) !== owner) continue;
      if (other._checked) { if (!skipMark) markDirty(other); other._checked = false; }
    }
  }

  function makeStyle(el) {
    var target = el._styleTarget;
    function setValue(name, value) {
      name = stylePropertyName(name);
      if (!name || name.length > 128) return;
      markDirty(el);
      var v = value == null ? '' : cleanString(_String(value), 2048);
      if (v === '') delete target[name]; else target[name] = v;
    }
    if (_Proxy) return new _Proxy(target, {
      set: function (t, prop, value) { if (typeof prop === 'string') { setValue(prop, value); return true; } t[prop] = value; return true; },
      deleteProperty: function (t, prop) { if (typeof prop === 'string' && hasOwn(t, prop)) { markDirty(el); delete t[prop]; } return true; }
    });
    
    var fallback = {
      setProperty: setValue,
      removeProperty: function (name) { var n = stylePropertyName(name); if (hasOwn(target, n)) { markDirty(el); delete target[n]; } return ''; },
      getPropertyValue: function (name) { var n = stylePropertyName(name); return hasOwn(target, n) ? target[n] : ''; }
    };
    ['display', 'visibility', 'color', 'backgroundColor', 'width', 'height', 'opacity', 'position', 'overflow'].forEach(function (p) {
      _Object.defineProperty(fallback, p, { enumerable: true, get: function () { return target[p] || ''; }, set: function (v) { setValue(p, v); } });
    });
    return fallback;
  }

  class Element {
    constructor(spec) {
      this._key = cleanString(spec.key == null ? '' : _String(spec.key), 128);
      this._tag = cleanString(spec.tag == null ? '' : _String(spec.tag), 64).toLowerCase();
      this._a = Object.create(null);
      var attrs = spec.attributes || {};
      var ak = keysOf(attrs);
      for (var i = 0; i < ak.length; i++) {
        var an = attrName(ak[i]);
        if (!an || an.length > 128) continue;
        this._a[an] = cleanString(attrs[ak[i]] == null ? '' : _String(attrs[ak[i]]), 2048);
      }
      this._text = cleanString(spec.text == null ? '' : _String(spec.text), MAX_STRING);
      this._textSet = false;
      this._innerHTML = '';
      this._children = [];
      this._parent = null;
      this._listeners = Object.create(null);
      this._inline = Object.create(null);
      this._styleTarget = parseStyle(this._a.style || '');
      delete this._a.style; 
      this._styleCssTextAtInit = formatStyle(this._styleTarget);
      this._style = makeStyle(this);
      this._dataset = Object.create(null);
      var dkeys = keysOf(this._a);
      for (var di = 0; di < dkeys.length; di++) if (dkeys[di].slice(0, 5) === 'data-') this._dataset[datasetKey(dkeys[di])] = this._a[dkeys[di]];
      this._value = this._a.value !== undefined ? this._a.value : '';
      if (isTextAreaElement(this)) this._value = this._text;
      if (isCheckable(this) && this._value === '') this._value = 'on';
      this._valueDirty = false;
      this._checked = isCheckable(this) && hasAttr(this, 'checked');
      this._selected = isOptionElement(this) && hasAttr(this, 'selected');
      this._disabled = false; 
      this._multiple = isSelectElement(this) && hasAttr(this, 'multiple');
      this._customValidity = '';
      this._validity = null;
      this._validationMessage = '';
      this._baseD = null; this._base = null;
      this._checkingValidity = false;
      this._form = null; 
    }
    get key() { return this._key; }
    get tagName() { return this._tag.toUpperCase(); }
    get nodeName() { return this.tagName; }
    get localName() { return this._tag; }
    get nodeType() { return 1; }
    get namespaceURI() { return this._tag === 'svg' ? 'http://www.w3.org/2000/svg' : 'http://www.w3.org/1999/xhtml'; }
    get ownerDocument() { return documentFacade; }
    get parentElement() { return this._parent; }
    get parentNode() { return this._parent; }
    get children() { return this._children.slice(); }
    get childNodes() { return this._children.slice(); }
    get childElementCount() { return this._children.length; }
    get firstElementChild() { return this._children[0] || null; }
    get lastElementChild() { return this._children[this._children.length - 1] || null; }
    get firstChild() { return this.firstElementChild; }
    get lastChild() { return this.lastElementChild; }
    get id() { return readAttr(this, 'id') || ''; }
    set id(v) { setAttributeInternal(this, 'id', v); }
    get name() { return readAttr(this, 'name') || ''; }
    set name(v) { setAttributeInternal(this, 'name', v); }
    get type() { if (isSelectElement(this)) return this._multiple ? 'select-multiple' : 'select-one'; if (isTextAreaElement(this)) return 'textarea'; return inputType(this); }
    set type(v) { setAttributeInternal(this, 'type', v); }
    get className() { return readAttr(this, 'class') || ''; }
    set className(v) { markDirty(this); setAttributeInternal(this, 'class', v == null ? '' : _String(v)); }
    get classList() { var el = this; return {
      add: function () { var toks = validateClassTokens(arguments); classListMutate(el, toks, true); },
      remove: function () { var toks = validateClassTokens(arguments); classListMutate(el, toks, false); },
      toggle: function (token, force) { return classListToggle(el, token, force); },
      contains: function (token) { return classTokens(el).indexOf(_String(token)) >= 0; },
      replace: function (a, b) { return classListReplace(el, a, b); },
      item: function (i) { return classTokens(el)[i] || null; },
      get length() { return classTokens(el).length; },
      get value() { return readAttr(el, 'class') || ''; },
      toString: function () { return readAttr(el, 'class') || ''; }
    }; }
    get hidden() { return hasAttr(this, 'hidden'); }
    set hidden(v) { markDirty(this); if (v) setAttributeInternal(this, 'hidden', ''); else removeAttributeInternal(this, 'hidden'); }
    get required() { return hasAttr(this, 'required'); }
    set required(v) { if (v) setAttributeInternal(this, 'required', ''); else removeAttributeInternal(this, 'required'); }
    get readOnly() { return hasAttr(this, 'readonly'); }
    set readOnly(v) { if (v) setAttributeInternal(this, 'readonly', ''); else removeAttributeInternal(this, 'readonly'); }
    get disabled() { return !!this._disabled; }
    set disabled(v) { markDirty(this); this._disabled = !!v; if (v) setAttributeInternal(this, 'disabled', '', true); else removeAttributeInternal(this, 'disabled', true); }
    get checked() { return !!this._checked; }
    set checked(v) { if (!isCheckable(this)) { this._checked = !!v; return; } markDirty(this); this._checked = !!v; resetRadioGroup(this); }
    get defaultChecked() { return hasAttr(this, 'checked'); }
    set defaultChecked(v) { if (v) setAttributeInternal(this, 'checked', ''); else removeAttributeInternal(this, 'checked'); }
    get value() { if (isSelectElement(this)) { var v = selectValue(this); return this._multiple ? (_Array.isArray(v) ? (v[0] || '') : '') : v; } return this._value; }
    set value(v) { setControlValue(this, v); }
    get defaultValue() { return readAttr(this, 'value') || ''; }
    set defaultValue(v) { setAttributeInternal(this, 'value', v); }
    get selected() { return isOptionElement(this) ? !!this._selected : false; }
    set selected(v) { setOptionSelected(this, !!v); }
    get selectedIndex() { return isSelectElement(this) ? selectIndex(this) : -1; }
    set selectedIndex(v) { setSelectIndex(this, v); }
    get multiple() { return isSelectElement(this) ? this._multiple : hasAttr(this, 'multiple'); }
    set multiple(v) { this._multiple = !!v; if (v) setAttributeInternal(this, 'multiple', ''); else removeAttributeInternal(this, 'multiple'); }
    get options() { if (!isSelectElement(this)) return undefined; return optionList(this); }
    get selectedOptions() { if (!isSelectElement(this)) return undefined; return selectedOptions(this); }
    get length() { if (isSelectElement(this)) return optionList(this).length; if (this._tag === 'form') return formControls(this).length; return undefined; }
    get textContent() { return getText(this); }
    set textContent(v) { setText(this, v); }
    get innerText() { return getText(this); }
    set innerText(v) { setText(this, v); }
    get innerHTML() { return this._innerHTML; }
    set innerHTML(v) { markDirty(this); this._innerHTML = cleanString(v == null ? '' : _String(v), MAX_STRING); if (this._children && this._children.length && this._innerHTML === '') { for (var i=0;i<this._children.length;i++) this._children[i]._parent = null; this._children = []; } }
    get outerHTML() { return this._innerHTML; }
    get style() { return this._style; }
    set style(v) { if (typeof v === 'string') { markDirty(this); this._styleTarget = parseStyle(v); this._style = makeStyle(this); } }
    get dataset() { return this._dataset; }
    get attributes() { var out = []; var ks = keysOf(this._a); for (var i=0;i<ks.length;i++) out.push({ name: ks[i], value: this._a[ks[i]] }); out.length = ks.length; return out; }
    get title() { return readAttr(this, 'title') || ''; }
    set title(v) { setAttributeInternal(this, 'title', v); }
    get placeholder() { return readAttr(this, 'placeholder') || ''; }
    set placeholder(v) { setAttributeInternal(this, 'placeholder', v); }
    get href() { return readAttr(this, 'href') || ''; }
    set href(v) { setAttributeInternal(this, 'href', v); }
    get src() { return readAttr(this, 'src') || ''; }
    set src(v) { setAttributeInternal(this, 'src', v); }
    get alt() { return readAttr(this, 'alt') || ''; }
    set alt(v) { setAttributeInternal(this, 'alt', v); }
    get action() { return readAttr(this, 'action') || ''; }
    set action(v) { setAttributeInternal(this, 'action', v); }
    get method() { return readAttr(this, 'method') || ''; }
    set method(v) { setAttributeInternal(this, 'method', v); }
    get enctype() { return readAttr(this, 'enctype') || ''; }
    set enctype(v) { setAttributeInternal(this, 'enctype', v); }
    get target() { return readAttr(this, 'target') || ''; }
    set target(v) { setAttributeInternal(this, 'target', v); }
    get noValidate() { return hasAttr(this, 'novalidate'); }
    set noValidate(v) { if (v) setAttributeInternal(this, 'novalidate', ''); else removeAttributeInternal(this, 'novalidate'); }
    get form() { return formOwner(this); }
    get labels() {
      var out = [];
      var id = readAttr(this, 'id');
      for (var i=0;i<allElements.length;i++) if (allElements[i]._tag === 'label') {
        var l = allElements[i];
        if ((id && readAttr(l, 'for') === id) || isDescendantOf(this, l)) out.push(l);
      }
      return out;
    }
    get formAction() { return readAttr(this, 'formaction') || ''; }
    set formAction(v) { setAttributeInternal(this, 'formaction', v); }
    get formMethod() { return readAttr(this, 'formmethod') || ''; }
    set formMethod(v) { setAttributeInternal(this, 'formmethod', v); }
    get formNoValidate() { return hasAttr(this, 'formnovalidate'); }
    set formNoValidate(v) { if (v) setAttributeInternal(this, 'formnovalidate', ''); else removeAttributeInternal(this, 'formnovalidate'); }
    get min() { return readAttr(this, 'min') || ''; }
    set min(v) { setAttributeInternal(this, 'min', v); }
    get max() { return readAttr(this, 'max') || ''; }
    set max(v) { setAttributeInternal(this, 'max', v); }
    get step() { return readAttr(this, 'step') || ''; }
    set step(v) { setAttributeInternal(this, 'step', v); }
    get minLength() { var v = readAttr(this, 'minlength'); return v === null ? -1 : _Number(v); }
    set minLength(v) { setAttributeInternal(this, 'minlength', v); }
    get maxLength() { var v = readAttr(this, 'maxlength'); return v === null ? -1 : _Number(v); }
    set maxLength(v) { setAttributeInternal(this, 'maxlength', v); }
    get pattern() { return readAttr(this, 'pattern') || ''; }
    set pattern(v) { setAttributeInternal(this, 'pattern', v); }
    get cols() { var v = readAttr(this, 'cols'); return v === null ? 20 : _Number(v); }
    set cols(v) { setAttributeInternal(this, 'cols', v); }
    get rows() { var v = readAttr(this, 'rows'); return v === null ? 2 : _Number(v); }
    set rows(v) { setAttributeInternal(this, 'rows', v); }
    get size() { var v = readAttr(this, 'size'); return v === null ? 20 : _Number(v); }
    set size(v) { setAttributeInternal(this, 'size', v); }
    get htmlFor() { return readAttr(this, 'for') || ''; }
    set htmlFor(v) { setAttributeInternal(this, 'for', v); }
    get control() { if (this._tag !== 'label') return undefined; var id = readAttr(this, 'for'); if (id) return elementsById[id] || null; return descendants(this, isControlElement, [])[0] || null; }

    getAttribute(name) { return readAttr(this, name); }
    getAttributeNames() { return keysOf(this._a); }
    hasAttribute(name) { return hasAttr(this, name); }
    setAttribute(name, value) { markDirty(this); setAttributeInternal(this, name, value); }
    removeAttribute(name) { markDirty(this); removeAttributeInternal(this, name); }
    toggleAttribute(name, force) { var has = hasAttr(this, name); var want = force === undefined ? !has : !!force; if (want === has) return has; if (want) this.setAttribute(name, ''); else this.removeAttribute(name); return want; }

    getRootNode() { return documentFacade; }
    closest(selector) { var el = this; while (el) { if (matchesSelectorList(el, selector)) return el; el = el._parent; } return null; }
    matches(selector) { return matchesSelectorList(this, selector); }
    contains(other) { if (other === this) return true; var p = other && other._parent; while (p) { if (p === this) return true; p = p._parent; } return false; }
    compareDocumentPosition() { return 0; }
    getElementsByTagName(tag) { return queryWithin(this, _String(tag || '*').toLowerCase(), false); }
    getElementsByClassName(cls) { var sel = '.' + _String(cls || '').trim().split(/\s+/).join('.'); return queryWithin(this, sel, false); }
    getElementsByName(name) { return getElementsByName(name, this); }
    querySelector(selector) { return queryWithin(this, selector, true); }
    querySelectorAll(selector) { return queryWithin(this, selector, false); }

    appendChild(child) { if (child && typeof child === 'object') { if (child._parent) { var pc = child._parent._children; var pi = pc.indexOf(child); if (pi >= 0) pc.splice(pi, 1); } child._parent = this; this._children.push(child); if (isOptionElement(child) && isSelectElement(this)) initSelect(this); } return child; }
    removeChild(child) { if (child && child._parent === this) { var i = this._children.indexOf(child); if (i >= 0) this._children.splice(i, 1); child._parent = null; } return child; }
    remove() { if (this._parent) { var p = this._parent; var i = p._children.indexOf(this); if (i >= 0) p._children.splice(i, 1); this._parent = null; } }
    cloneNode() { return null; }

    addEventListener(type, listener, options) { addListener(this, type, listener, options); }
    removeEventListener(type, listener, options) { removeListener(this, type, listener, options); }
    dispatchEvent(event) { return dispatchSynthetic(this, event); }

    focus() { }
    blur() { }
    click() { if (this._disabled) return; var ev = new EventFacade('click', { bubbles: true, cancelable: true }); dispatchSynthetic(this, ev); }
    requestSubmit(submitter) { if (isControlElement(this)) { var f = formOwner(this); if (f) return requestSubmitFacade(f, submitter || this); return false; } return requestSubmitFacade(this, submitter); }
    reset() { if (this._tag === 'form') formReset(this); }
    submit() { if (this._tag === 'form') {  var action = readAttr(this, 'action'); if (action) recordNavigation(action); } }

    get elements() { if (this._tag !== 'form' && this._tag !== 'fieldset') return undefined; return formControls(this); }
    get namedItem() { return undefined; }

    get checkValidityForm() { return undefined; }
    get validity() { return validityObject(this); }
    get validationMessage() { return this._validationMessage || (isControlElement(this) ? validationMessageFor(this) : ''); }
    get willValidate() { return willValidate(this); }
    setCustomValidity(message) { if (isControlElement(this)) { markDirty(this); this._customValidity = message == null ? '' : cleanString(_String(message), 1024); this._validationMessage = this._customValidity; } }
    checkValidity() { if (this._tag === 'form' || this._tag === 'fieldset') return formCheckValidity(this); return elementCheckValidity(this); }
    reportValidity() { if (this._tag === 'form' || this._tag === 'fieldset') return formCheckValidity(this); return elementCheckValidity(this); }

    getClientRects() { return []; }
    getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: function () { return {}; } }; }
    scrollIntoView() { }
    scroll() { }
    scrollTo() { }

    toString() { return '[object HTML' + (this._tag ? this._tag.charAt(0).toUpperCase() + this._tag.slice(1) : '') + 'Element]'; }
  }

  function validateClassTokens(args) { var out = []; for (var i=0;i<args.length;i++) { var t = _String(args[i]); if (!t || /\s/.test(t)) throw new _Error('class token must not contain whitespace'); out.push(t); } return out; }
  function classListMutate(el, tokens, add) { markDirty(el); var cls = classTokens(el); var changed = false; for (var i=0;i<tokens.length;i++) { var idx = cls.indexOf(tokens[i]); if (add && idx < 0) { cls.push(tokens[i]); changed = true; } else if (!add && idx >= 0) { cls.splice(idx, 1); changed = true; } } if (changed) setAttributeInternal(el, 'class', cls.join(' ')); }
  function classListToggle(el, token, force) { token = _String(token); if (!token || /\s/.test(token)) throw new _Error('invalid token'); var cls = classTokens(el); var idx = cls.indexOf(token); var want = force === undefined ? idx < 0 : !!force; if (want === (idx >= 0)) return want; markDirty(el); if (want) cls.push(token); else cls.splice(idx, 1); setAttributeInternal(el, 'class', cls.join(' ')); return want; }
  function classListReplace(el, oldTok, newTok) { oldTok = _String(oldTok); newTok = _String(newTok); var cls = classTokens(el); var idx = cls.indexOf(oldTok); if (idx < 0) return false; markDirty(el); cls[idx] = newTok; setAttributeInternal(el, 'class', cls.join(' ')); return true; }

  function setAttributeInternal(el, name, value, noRefresh) {
    markDirty(el);
    var n = attrName(name); if (!n || n.length > 128) return;
    var v = cleanString(value == null ? '' : _String(value), 2048);
    if (n === 'style') { el._styleTarget = parseStyle(v); el._style = makeStyle(el); el._a.style = v; } 
    if (n === 'style') { delete el._a.style; } 
    else el._a[n] = v;
    if (n === 'data-') { }
    if (n.slice(0,5) === 'data-') el._dataset[datasetKey(n)] = v;
    if (n === 'class') {  }
    if (n === 'multiple' && isSelectElement(el)) { el._multiple = true; initSelect(el); }
    if (n === 'value' && isControlElement(el) && !el._valueDirty) el._value = v;
    if (n === 'checked' && isCheckable(el)) el._checked = true;
    if (n === 'selected' && isOptionElement(el)) setOptionSelected(el, true);
    if (n === 'disabled') { if (!noRefresh) el._disabled = true; }
    if (n === 'id') {  elementsById[v] = el; }
  }
  function removeAttributeInternal(el, name, noRefresh) {
    markDirty(el);
    var n = attrName(name); if (!n) return;
    if (n === 'style') { el._styleTarget = Object.create(null); el._style = makeStyle(el); }
    delete el._a[n];
    if (n.slice(0,5) === 'data-') delete el._dataset[datasetKey(n)];
    if (n === 'multiple' && isSelectElement(el)) { el._multiple = false; initSelect(el); }
    if (n === 'checked' && isCheckable(el)) el._checked = false;
    if (n === 'selected' && isOptionElement(el)) setOptionSelected(el, false);
    if (n === 'disabled') { if (!noRefresh) el._disabled = false; }
  }

  function setControlValue(el, v, fromPatch) {
    if (isSelectElement(el)) {
      if (!fromPatch) markDirty(el);
      var opts = optionList(el);
      if (_Array.isArray(v)) {
        for (var i=0;i<opts.length;i++) setOptionSelected(el && opts[i], v.indexOf(optionValue(opts[i])) >= 0, true);
      } else {
        var target = v == null ? '' : _String(v);
        var found = false;
        for (var j=0;j<opts.length;j++) {
          var match = optionValue(opts[j]) === target;
          if (match && (el._multiple || !found)) { setOptionSelected(opts[j], true, true); found = true; }
          else setOptionSelected(opts[j], false, true);
        }
      }
      return;
    }
    if (!isControlElement(el)) return;
    if (!fromPatch) markDirty(el);
    el._value = v == null ? '' : cleanString(_String(v), MAX_STRING);
    el._valueDirty = true;
  }

  function setOptionSelected(option, selected, silent) {
    if (!isOptionElement(option)) return;
    var select = null; var p = option._parent; while (p) { if (isSelectElement(p)) { select = p; break; } p = p._parent; }
    if (select) markDirty(select);
    if (selected && select && !select._multiple) {
      var opts = optionList(select);
      for (var i=0;i<opts.length;i++) if (opts[i] !== option && opts[i]._selected) { opts[i]._selected = false; }
    }
    if (option._selected !== !!selected) { option._selected = !!selected; }
    void silent;
  }

  function setSelectIndex(select, v) {
    if (!isSelectElement(select)) return;
    markDirty(select);
    var i = _Number(v); if (!isFinite(i)) i = -1; i = i < 0 ? -1 : _Math.floor(i);
    var opts = optionList(select);
    for (var j=0;j<opts.length;j++) opts[j]._selected = (j === i);
  }

  function formControls(formOrFieldset) {
    var arr = [];
    if (!formOrFieldset) return arr;
    if (formOrFieldset._tag === 'form') {
      for (var i=0;i<allElements.length;i++) { var el = allElements[i]; if (isControlElement(el) && formOwner(el) === formOrFieldset) arr.push(el); }
    } else {
      descendants(formOrFieldset, isControlElement, arr);
    }
    
    for (var j=0;j<arr.length;j++) { var name = readAttr(arr[j], 'name') || readAttr(arr[j], 'id'); if (name && arr[name] === undefined) arr[name] = arr[j]; }
    arr.namedItem = function (n) { return arr[n] || null; };
    arr.item = function (i) { return arr[i] || null; };
    return arr;
  }

  
  function firstLegend(fieldset) { var ch = fieldset._children; for (var i=0;i<ch.length;i++) if (ch[i]._tag === 'legend') return ch[i]; return null; }
  function disabledByFieldset(el) {
    var p = el._parent;
    while (p) {
      if (p._tag === 'fieldset' && hasAttr(p, 'disabled')) {
        var legend = firstLegend(p);
        if (!(legend && (legend === el || isDescendantOf(el, legend)))) return true;
      }
      p = p._parent;
    }
    return false;
  }
  function computeDisabled(el) { return hasAttr(el, 'disabled') || disabledByFieldset(el); }

  function initSelect(select) {
    if (!isSelectElement(select)) return;
    select._multiple = hasAttr(select, 'multiple');
    var opts = optionList(select); var any = false;
    for (var i=0;i<opts.length;i++) if (opts[i]._selected) { any = true; break; }
    if (!select._multiple && opts.length && !any) {
      var chosen = -1;
      for (var j=0;j<opts.length;j++) if (!optionDisabled(opts[j])) { chosen = j; break; }
      if (chosen < 0) chosen = 0;
      opts[chosen]._selected = true;
    }
    
    if (!select._multiple) { var seen = false; for (var k=0;k<opts.length;k++) if (opts[k]._selected) { if (seen) opts[k]._selected = false; else seen = true; } }
  }

  function formAssociatedControls(form) { return formControls(form); } 

  
  function makeEvent(type, init) {
    var e = new EventFacade(type, init || {});
    return e;
  }
  class EventFacade {
    constructor(type, init) {
      init = init || {};
      this.type = _String(type || '');
      this.bubbles = !!init.bubbles;
      this.cancelable = !!init.cancelable;
      this.composed = !!init.composed;
      this.detail = init.detail;
      this.submitter = init.submitter || null;
      this.target = null; this.currentTarget = null; this.srcElement = null;
      this.defaultPrevented = false; this._stopped = false; this._immediatelyStopped = false;
      this.eventPhase = 0; this.isTrusted = false; this.timeStamp = 0;
      this._returnValue = true;
    }
    get returnValue() { return this._returnValue; }
    set returnValue(v) { if (v === false) this.preventDefault(); else this._returnValue = true; }
    preventDefault() { if (this.cancelable) { this.defaultPrevented = true; this._returnValue = false; } }
    stopPropagation() { this._stopped = true; }
    stopImmediatePropagation() { this._stopped = true; this._immediatelyStopped = true; }
    composedPath() { if (!this.target) return []; var out = []; var p = this.target; while (p) { out.push(p); p = p._parent; } if (documentFacade) out.push(documentFacade); out.push(windowFacade); return out; }
    get AT_TARGET() { return 2; } get BUBBLING_PHASE() { return 3; } get CAPTURING_PHASE() { return 1; }
  }
  EventFacade.AT_TARGET = 2; EventFacade.BUBBLING_PHASE = 3; EventFacade.CAPTURING_PHASE = 1; EventFacade.NONE = 0;
  class CustomEventFacade extends EventFacade { constructor(type, init) { super(type, init); this.detail = init && hasOwn(init, 'detail') ? init.detail : null; } }
  class KeyboardEventFacade extends EventFacade { constructor(type, init) { super(type, init); init = init || {}; this.key = init.key || ''; this.code = init.code || ''; this.keyCode = init.keyCode || 0; this.which = init.which || this.keyCode; this.altKey=!!init.altKey; this.ctrlKey=!!init.ctrlKey; this.metaKey=!!init.metaKey; this.shiftKey=!!init.shiftKey; } }
  class MouseEventFacade extends EventFacade { constructor(type, init) { super(type, init); init = init || {}; this.button = init.button || 0; this.buttons = init.buttons || 0; this.clientX = init.clientX || 0; this.clientY = init.clientY || 0; this.altKey=!!init.altKey; this.ctrlKey=!!init.ctrlKey; this.metaKey=!!init.metaKey; this.shiftKey=!!init.shiftKey; } }
  class InputEventFacade extends EventFacade { constructor(type, init) { super(type, init); this.data = init && init.data || null; this.inputType = init && init.inputType || ''; } }

  function addListener(target, type, listener, options) {
    if (!listener || (typeof listener !== 'function' && typeof listener !== 'object')) return;
    type = _String(type || '').toLowerCase(); if (!type || type.length > 64) return;
    var capture = false, once = false;
    if (typeof options === 'boolean') capture = options;
    else if (options) { capture = !!options.capture; once = !!options.once; }
    var list = target._listeners[type]; if (!list) { list = []; target._listeners[type] = list; }
    for (var i=0;i<list.length;i++) if (list[i].listener === listener && list[i].capture === capture) return; 
    if (list.length < 128) list.push({ listener: listener, capture: capture, once: once });
  }
  function removeListener(target, type, listener, options) {
    type = _String(type || '').toLowerCase(); var list = target._listeners[type]; if (!list) return;
    var capture = typeof options === 'boolean' ? options : !!(options && options.capture);
    for (var i=0;i<list.length;i++) if (list[i].listener === listener && list[i].capture === capture) { list.splice(i, 1); return; }
  }

  var windowFacade = null; 

  function eventState() { return currentDispatch || registrationState; }

  function outputValue(v, depth, seen) {
    if (v === undefined) return undefined;
    if (v === null) return null;
    var t = typeof v;
    if (t === 'boolean') return v;
    if (t === 'number') return typeof v === 'number' && isFinite(v) ? v : null;
    if (t === 'string') return cleanString(v, MAX_STRING);
    if (t === 'bigint') return cleanString(_String(v) + 'n', MAX_STRING);
    if (t !== 'object') return undefined; 
    if (depth >= 4) return undefined;
    seen = seen || [];
    if (seen.indexOf(v) >= 0) return undefined;
    seen.push(v);
    if (_Array.isArray(v)) { var arr = []; for (var i=0;i<v.length && i<32;i++) { var av = outputValue(v[i], depth+1, seen); arr.push(av === undefined ? null : av); } return arr; }
    
    if (v instanceof Element) return undefined;
    var out = {}; var ks = keysOf(v); var n = 0;
    for (var j=0;j<ks.length && n<32;j++) { var k = ks[j]; if (k.length > 128 || k === '__proto__' || k === 'constructor' || k === 'prototype') continue; var pv = outputValue(v[k], depth+1, seen); if (pv !== undefined) { out[k] = pv; n++; } }
    return out;
  }

  function noteError(err) { var d = eventState(); if (!d) return; if (d.errors.length >= MAX_ERRORS) { if (!d.errorsOverflow) { d.errorsOverflow = true; d.errors.push('Further errors suppressed.'); } return; } d.errors.push(errorToString(err)); }

  function callListener(fn, thisArg, event) {
    var r;
    try {
      if (typeof fn === 'function') r = fn.call(thisArg, event);
      else if (fn && typeof fn.handleEvent === 'function') r = fn.handleEvent(event);
      else return undefined;
    } catch (err) { noteError(err); return undefined; }
    if (r && typeof r.then === 'function') {
      
      
      try { _Promise.resolve(r).then(undefined, function (e) { noteError(e); }); } catch (e2) { noteError(e2); }
    }
    return r;
  } callListener._isFacade = true;

  function invokeInline(el, event) {
    var fn = el._inline && el._inline[event.type];
    if (typeof fn !== 'function') return undefined;
    var r = callListener(fn, el, event);
    if (event.cancelable && r === false) event.preventDefault();
    return r;
  }

  function invokeAtTargetPhase(node, event, capturing) {
    if (event._immediatelyStopped) return;
    var listeners = node._listeners && node._listeners[event.type];
    if (listeners && listeners.length) {
      var copy = listeners.slice();
      for (var i=0;i<copy.length;i++) {
        if (event._immediatelyStopped) break;
        var rec = copy[i];
        if (!!rec.capture !== !!capturing) {
          
          if (!(node === event.target)) continue;
        }
        if (rec.once) removeListener(node, event.type, rec.listener, { capture: rec.capture });
        event.currentTarget = node; event.eventPhase = node === event.target ? 2 : (capturing ? 1 : 3);
        callListener(rec.listener, node, event);
      }
    }
    
  }

  function invokeInlineAndListeners(node, event, capturing) {
    if (event._immediatelyStopped) return;
    
    if (node instanceof Element && !capturing) {
      event.currentTarget = node; event.eventPhase = node === event.target ? 2 : 3;
      var r = invokeInline(node, event);
      if (event.type && !capturing && node === event.target) { 
        recordDetail(r);
      } else if (r !== undefined) recordDetail(r);
    }
    invokeAtTargetPhase(node, event, capturing);
  }

  function recordDetail(r) { var d = eventState(); if (!d || d.detailSet) return; var o; try { o = outputValue(r, 0, []); } catch (e) { return; } if (o === undefined) return; d.detail = o; d.detailSet = true; }

  function dispatchEventFacade(target, event) {
    
    var path = []; var p = target;
    while (p) { path.unshift(p); p = p._parent; }
    var full = [windowPseudo, documentFacade].concat(path);
    
    if (target === documentFacade) full = [windowPseudo, documentFacade];
    else if (target === windowPseudo) full = [windowPseudo];
    event.target = target; event.srcElement = target;
    
    for (var i=0;i<full.length - 1;i++) {
      if (event._stopped) break;
      invokeInlineAndListeners(full[i], event, true);
    }
    
    if (!event._stopped) {
      if (event.bubbles) {
        for (var j=full.length - 1;j>=0;j--) {
          if (event._stopped) break;
          invokeInlineAndListeners(full[j], event, false);
        }
      } else {
        invokeInlineAndListeners(target, event, false);
      }
    }
    event.currentTarget = null; event.eventPhase = 0;
    return !(event.cancelable && event.defaultPrevented);
  }

  function dispatchSynthetic(target, event) {
    if (!event || typeof event.type !== 'string') throw new _TypeError('dispatchEvent requires an Event');
    var e = event;
    if (!(e instanceof EventFacade)) {
      
      var wrap = new EventFacade(e.type, { bubbles: !!e.bubbles, cancelable: !!e.cancelable, detail: e.detail, submitter: e.submitter });
      e = wrap;
    }
    e.defaultPrevented = false; e._stopped = false; e._immediatelyStopped = false; e._returnValue = true;
    return dispatchEventFacade(target, e);
  }

  var windowPseudo = { _listeners: Object.create(null), _isWindow: true };

  
  var VALIDITY_FIELDS = ['valueMissing', 'typeMismatch', 'patternMismatch', 'tooLong', 'tooShort', 'rangeUnderflow', 'rangeOverflow', 'stepMismatch', 'badInput'];
  function willValidate(el) {
    if (!isControlElement(el)) return false;
    if (el._disabled) return false;
    if (hasAttr(el, 'readonly')) return false;
    if (isButtonElement(el)) return false;
    var t = inputType(el);
    if (isInputElement(el) && (t === 'hidden' || t === 'button' || t === 'submit' || t === 'reset' || t === 'image')) return false;
    return true;
  }
  function computeValidity(el, ignoreReentry) {
    var out = { valueMissing: false, typeMismatch: false, patternMismatch: false, tooLong: false, tooShort: false, rangeUnderflow: false, rangeOverflow: false, stepMismatch: false, badInput: false, customError: false, valid: true };
    if (!isControlElement(el)) return out;
    var custom = el._customValidity || '';
    var supplied = el._validity;
    if (supplied) {
      for (var i=0;i<VALIDITY_FIELDS.length;i++) { var f = VALIDITY_FIELDS[i]; if (supplied[f]) out[f] = true; }
      if (typeof supplied.valid === 'boolean') out.valid = supplied.valid;
      else { var any = false; for (var j=0;j<VALIDITY_FIELDS.length;j++) if (out[VALIDITY_FIELDS[j]]) { any = true; break; } if (any) out.valid = false; }
    }
    if (custom) { out.customError = true; out.valid = false; }
    return out;
  }
  function validityObject(el) { return computeValidity(el); }
  function validationMessageFor(el) { var v = computeValidity(el); if (v.valid) return ''; return el._customValidity || 'Constraints validation failed.'; }
  function elementCheckValidity(el) {
    if (!isControlElement(el)) return true;
    var v = computeValidity(el);
    el._validationMessage = v.valid ? '' : (el._customValidity || 'Constraints validation failed.');
    if (!v.valid && !el._checkingValidity) {
      el._checkingValidity = true;
      try {
        var ev = new EventFacade('invalid', { bubbles: false, cancelable: true });
        dispatchEventFacade(el, ev); 
      } catch (e) {  }
      finally { el._checkingValidity = false; }
    }
    return v.valid;
  }
  function formCheckValidity(form) { var controls = formControls(form); var ok = true; for (var i=0;i<controls.length;i++) { var c = controls[i]; if (!willValidate(c)) continue; if (!elementCheckValidity(c)) ok = false; } return ok; }

  
  function successfulControls(form) {
    var controls = form ? formControls(form) : allElements.filter(function (e) { return isControlElement(e); });
    var out = [];
    for (var i=0;i<controls.length;i++) {
      var c = controls[i];
      var name = readAttr(c, 'name'); if (!name) continue;
      if (c._disabled) continue;
      if (isButtonElement(c)) continue;
      var t = inputType(c);
      if (isInputElement(c) && (t === 'button' || t === 'submit' || t === 'reset' || t === 'image' || t === 'file')) continue; 
      if (isCheckable(c) && !c._checked) continue;
      if (isSelectElement(c)) {
        var opts = selectedOptions(c); var any = false;
        for (var j=0;j<opts.length;j++) if (!optionDisabled(opts[j])) { out.push([name, optionValue(opts[j])]); any = true; }
        continue;
      }
      var v = isCheckable(c) ? (c._value === '' ? 'on' : c._value) : c._value;
      out.push([name, v == null ? '' : _String(v)]);
    }
    return out;
  }

  class FormDataFacade {
    constructor(form) {
      this._entries = [];
      if (form !== undefined && form !== null) {
        if (!(form instanceof Element) || form._tag !== 'form') throw new _TypeError('FormData requires a form element');
        var pairs = successfulControls(form);
        for (var i=0;i<pairs.length;i++) this._entries.push([cleanString(pairs[i][0], MAX_STRING), cleanString(pairs[i][1], MAX_STRING)]);
      }
    }
    append(name, value) { assertFormDataName(name); this._entries.push([cleanString(_String(name), MAX_STRING), cleanString(_String(value), MAX_STRING)]); }
    delete(name) { name = _String(name); this._entries = this._entries.filter(function (p) { return p[0] !== name; }); }
    get(name) { name = _String(name); for (var i=0;i<this._entries.length;i++) if (this._entries[i][0] === name) return this._entries[i][1]; return null; }
    getAll(name) { name = _String(name); var out = []; for (var i=0;i<this._entries.length;i++) if (this._entries[i][0] === name) out.push(this._entries[i][1]); return out; }
    has(name) { name = _String(name); for (var i=0;i<this._entries.length;i++) if (this._entries[i][0] === name) return true; return false; }
    set(name, value) { assertFormDataName(name); name = _String(name); var first = -1; for (var i=0;i<this._entries.length;i++) if (this._entries[i][0] === name) { if (first < 0) first = i; } if (first < 0) { this._entries.push([cleanString(name, MAX_STRING), cleanString(_String(value), MAX_STRING)]); return; } var next = this._entries.filter(function (p, idx) { return p[0] !== name || idx === first; }); next[first] = [cleanString(name, MAX_STRING), cleanString(_String(value), MAX_STRING)]; 
      
      var rebuilt = []; var placed = false;
      for (var j=0;j<this._entries.length;j++) { if (this._entries[j][0] !== name) { rebuilt.push(this._entries[j]); } else if (!placed) { rebuilt.push([cleanString(name, MAX_STRING), cleanString(_String(value), MAX_STRING)]); placed = true; } }
      this._entries = rebuilt; }
    forEach(callback, thisArg) { if (typeof callback !== 'function') throw new _TypeError('callback required'); var e = this._entries.slice(); for (var i=0;i<e.length;i++) callback.call(thisArg, e[i][1], e[i][0], this); }
    entries() { return this._entries.slice(); }
    keys() { return this._entries.map(function (p) { return p[0]; }); }
    values() { return this._entries.map(function (p) { return p[1]; }); }
    [_Symbol ? _Symbol.iterator : '@@iterator']() { return this.entries()[_Symbol ? _Symbol.iterator : '@@iterator'](); }
    toString() { return '[object FormData]'; }
  }
  function assertFormDataName(name) { if (name === undefined || name === null) throw new _TypeError('name required'); }

  function percentEncode(s) { return encodeURIComponent(_String(s)).replace(/[!'()*]/g, function (c) { return '%' + c.charCodeAt(0).toString(16).toUpperCase(); }); }
  function encodeQuery(entries) { return entries.map(function (p) { return percentEncode(p[0]) + '=' + percentEncode(p[1]); }).join('&'); }

  class URLSearchParamsFacade {
    constructor(init) {
      this._entries = [];
      if (typeof init === 'string') {
        var src = init.charAt(0) === '?' ? init.slice(1) : init;
        if (src) { var parts = src.split('&'); for (var i=0;i<parts.length;i++) { if (!parts[i]) continue; var eq = parts[i].indexOf('='); var k = eq < 0 ? parts[i] : parts[i].slice(0, eq); var v = eq < 0 ? '' : parts[i].slice(eq + 1); this._entries.push([decodeQueryPart(k), decodeQueryPart(v)]); } }
      } else if (init instanceof URLSearchParamsFacade) { this._entries = init._entries.slice(); }
      else if (init && typeof init === 'object') { if (_Array.isArray(init)) { for (var j=0;j<init.length;j++) { if (!_Array.isArray(init[j]) || init[j].length < 2) throw new _TypeError('sequence pairs required'); this._entries.push([_String(init[j][0]), _String(init[j][1])]); } } else { var ks = keysOf(init); for (var kk=0;kk<ks.length;kk++) this._entries.push([ks[kk], _String(init[ks[kk]])]); } }
    }
    append(k, v) { this._entries.push([_String(k), _String(v)]); }
    delete(k) { k = _String(k); this._entries = this._entries.filter(function (p) { return p[0] !== k; }); }
    get(k) { k = _String(k); for (var i=0;i<this._entries.length;i++) if (this._entries[i][0] === k) return this._entries[i][1]; return null; }
    getAll(k) { k = _String(k); var out = []; for (var i=0;i<this._entries.length;i++) if (this._entries[i][0] === k) out.push(this._entries[i][1]); return out; }
    has(k) { return this.get(k) !== null; }
    set(k, v) { k = _String(k); var found = false; var out = []; for (var i=0;i<this._entries.length;i++) { if (this._entries[i][0] === k) { if (!found) { out.push([k, _String(v)]); found = true; } } else out.push(this._entries[i]); } if (!found) out.push([k, _String(v)]); this._entries = out; }
    sort() { this._entries.sort(function (a, b) { return a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0); }); }
    forEach(cb, thisArg) { var e = this._entries.slice(); for (var i=0;i<e.length;i++) cb.call(thisArg, e[i][1], e[i][0], this); }
    entries() { return this._entries.slice(); }
    keys() { return this._entries.map(function (p) { return p[0]; }); }
    values() { return this._entries.map(function (p) { return p[1]; }); }
    [_Symbol ? _Symbol.iterator : '@@iterator']() { return this.entries()[_Symbol ? _Symbol.iterator : '@@iterator'](); }
    toString() { return encodeQuery(this._entries); }
  }
  function decodeQueryPart(s) { try { return decodeURIComponent(_String(s).replace(/\+/g, ' ')); } catch (e) { return _String(s); } }

  
  var locationState = { href: payload.pageUrl || '' };
  function recordNavigation(url) { var d = eventState(); var u = cleanString(_String(url == null ? '' : url), 2048); locationState.href = u; if (d && ('navigation' in d)) d.navigation = u; return u; }
  var locationFacade = {
    get href() { return locationState.href; },
    set href(v) { recordNavigation(v); },
    get protocol() { try { return new _URL(locationState.href).protocol; } catch (e) { return ''; } },
    get host() { try { return new _URL(locationState.href).host; } catch (e) { return ''; } },
    get hostname() { try { return new _URL(locationState.href).hostname; } catch (e) { return ''; } },
    get pathname() { try { return new _URL(locationState.href).pathname; } catch (e) { return ''; } },
    get search() { try { return new _URL(locationState.href).search; } catch (e) { return ''; } },
    get hash() { try { return new _URL(locationState.href).hash; } catch (e) { return ''; } },
    get origin() { try { return new _URL(locationState.href).origin; } catch (e) { return ''; } },
    assign: function (u) { return recordNavigation(u); },
    replace: function (u) { return recordNavigation(u); },
    reload: function () { },
    toString: function () { return locationState.href; }
  };
  
  function _URL(u) { return _parseURL(u); }
  function _parseURL(u) {
    var m = /^([a-zA-Z][a-zA-Z0-9+.-]*:)?(?:\/\/([^/?#]*))?([^?#]*)(\?[^#]*)?(#.*)?$/.exec(_String(u));
    if (!m) throw new _Error('invalid URL');
    var authority = m[2] || ''; var authSplit = authority.split('@'); var hostPart = authSplit[authSplit.length - 1] || '';
    return { protocol: m[1] || '', host: hostPart, hostname: hostPart.split(':')[0], pathname: m[3] || '', search: m[4] || '', hash: m[5] || '', origin: (m[1] && hostPart) ? m[1] + '//' + hostPart : '' };
  }
  var historyFacade = {
    get length() { return 0; },
    get state() { return null; },
    pushState: function (state, title, url) { if (url !== undefined && url !== null) recordNavigation(url); },
    replaceState: function (state, title, url) { if (url !== undefined && url !== null) recordNavigation(url); },
    go: function () { }, back: function () { }, forward: function () { }
  };

  
  class ResponseFacade {
    constructor(data) {
      this.status = _Number(data.status) || 0;
      this.ok = !!data.ok;
      this.statusText = '';
      this.url = cleanString(data.url == null ? '' : _String(data.url), 2048);
      this.type = 'basic';
      this.redirected = false;
      this.bodyUsed = false;
      this._body = cleanString(data.body == null ? '' : _String(data.body), limits.maxResponseChars);
      var h = data.headers || {}; var lower = Object.create(null);
      var hk = keysOf(h); for (var i=0;i<hk.length;i++) lower[_String(hk[i]).toLowerCase()] = cleanString(h[hk[i]], 2048);
      this._headersObj = lower;
      this.headers = {
        get: function (name) { name = _String(name || '').toLowerCase(); return hasOwn(lower, name) ? lower[name] : null; },
        has: function (name) { return hasOwn(lower, _String(name || '').toLowerCase()); },
        forEach: function (cb, thisArg) { var ks = keysOf(lower); for (var j=0;j<ks.length;j++) cb.call(thisArg, lower[ks[j]], ks[j], this); },
        entries: function () { return keysOf(lower).map(function (k) { return [k, lower[k]]; }); },
        keys: function () { return keysOf(lower); },
        values: function () { var ks = keysOf(lower); var out = []; for (var k=0;k<ks.length;k++) out.push(lower[ks[k]]); return out; }
      };
    }
    text() { this.bodyUsed = true; return _Promise.resolve(this._body); }
    json() { this.bodyUsed = true; var body = this._body; return _Promise.resolve().then(function () { return _JSON.parse(body); }); }
    clone() { return new ResponseFacade({ status: this.status, ok: this.ok, url: this.url, headers: {}, body: this._body }); }
    arrayBuffer() { return _Promise.resolve(new ArrayBuffer(0)); }
    blob() { return _Promise.resolve({}); }
  }

  function headersToObject(h) {
    var out = Object.create(null);
    if (!h) return out;
    if (h instanceof URLSearchParamsFacade) { h.forEach(function (v, k) { out[k] = v; }); return out; }
    if (_Array.isArray(h)) { for (var i=0;i<h.length;i++) { if (_Array.isArray(h[i]) && h[i].length >= 2) out[_String(h[i][0])] = _String(h[i][1]); } return out; }
    var ks = keysOf(h); for (var j=0;j<ks.length;j++) out[_String(ks[j])] = _String(h[ks[j]]); return out;
  }
  function bodyToString(body, headers) {
    if (body === undefined || body === null) return undefined;
    if (typeof body === 'string') return body;
    if (body instanceof FormDataFacade) { return encodeQuery(body._entries); } 
    if (body instanceof URLSearchParamsFacade) return body.toString();
    if (typeof body.toString === 'function' && body.toString !== _Object.prototype.toString) return _String(body.toString());
    return _String(body);
  }

  function currentNetwork() { var d = eventState(); return { d: d, allowed: !!(d && d.networkAllowed && d.networkCallbackPresent) }; }
  function networkNote(msg, url) { noteError('Network blocked or failed: ' + cleanString(_String(msg), 120) + (url ? ' (' + cleanString(_String(url), 120) + ')' : '')); }

  function requestOut(url, opts, methodOverride) {
    var cn = currentNetwork(); var d = cn.d;
    if (!cn.allowed) { networkNote('access is not available', url); return _Promise.reject(new _Error('Network access is unavailable')); }
    if (d.requestCount >= d.maxRequests) { networkNote('request limit exceeded', url); return _Promise.reject(new _Error('Network request limit exceeded')); }
    var method = _String(methodOverride || (opts && opts.method) || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST') { networkNote('method not allowed', url); return _Promise.reject(new _Error('Only GET and POST requests are supported')); }
    var headers;
    try { headers = headersToObject(opts && opts.headers); } catch (e) { networkNote('invalid headers', url); return _Promise.reject(new _Error('Invalid headers')); }
    var body;
    try { body = bodyToString(opts && opts.body, headers); } catch (e2) { networkNote('invalid body', url); return _Promise.reject(new _Error('Invalid body')); }
    
    if (body !== undefined && body.length > d.maxRequestBodyChars) { networkNote('request body too large', url); return _Promise.reject(new _Error('Request body too large')); }
    
    var req = { url: _String(url == null ? '' : url), method: method, headers: headers, ...(body !== undefined ? { body: body } : {}) };
    var reqJson;
    try { reqJson = _stringify(req); if (typeof reqJson !== 'string' || reqJson.length > d.maxRequestBodyChars + 8192) { networkNote('request too large', url); return _Promise.reject(new _Error('Request too large')); } } catch (e3) { networkNote('request not serialisable', url); return _Promise.reject(new _Error('Request not serialisable')); }
    d.requestCount++;
    var hp = null;
    try { hp = control.hostFetch(reqJson); } catch (e4) { networkNote(errorToString(e4), url); return _Promise.reject(new _Error(errorToString(e4))); }
    if (!hp || typeof hp.then !== 'function') { networkNote('host bridge unavailable', url); return _Promise.reject(new _Error('Network bridge unavailable')); }
    return hp.then(function (raw) {
      var out;
      try { out = _parse(raw); } catch (e5) { networkNote('invalid host response', url); throw new _Error('Network response could not be read'); }
      if (!out || out.ok !== true) { var msg = out && out.error ? _String(out.error) : 'Network request failed'; 
        throw new _Error(msg); }
      return new ResponseFacade(out.response);
    }, function (err) { networkNote(errorToString(err), url); throw err; });
  }

  function fetchFacade(input, opts) {
    var url = typeof input === 'string' ? input : (input && typeof input.url === 'string' ? input.url : _String(input || ''));
    return requestOut(url, opts || {}, undefined);
  }

  class XMLHttpRequestFacade {
    constructor() { this.readyState = 0; this.status = 0; this.statusText = ''; this.responseText = ''; this.response = ''; this.responseType = ''; this.responseURL = ''; this.timeout = 0; this.withCredentials = false; this._method = 'GET'; this._url = ''; this._headers = Object.create(null); this._listeners = Object.create(null); this.onreadystatechange = null; this.onload = null; this.onerror = null; this.onabort = null; this.ontimeout = null; this.onloadend = null; this._sent = false; this._aborted = false; this._responseHeaders = Object.create(null); }
    open(method, url, async, user, password) { if (this._sent) { this._sent = false; } this._method = _String(method || 'GET').toUpperCase(); this._url = _String(url || ''); this.readyState = 1; this._headers = Object.create(null); this.status = 0; this.responseText = ''; this.response = ''; this._sent = false; this._aborted = false; this._setReady(1); }
    setRequestHeader(name, value) { if (this.readyState !== 1 || this._sent) throw new _Error('setRequestHeader requires an opened request'); name = _String(name); if (!name || /[^\x00-\xff]/.test(name)) throw new _Error('invalid header name'); var v = _String(value); 
      if (name.length > 256 || v.length > 4096) throw new _Error('header too large'); var key = name.toLowerCase(); this._headers[key] = (this._headers[key] ? this._headers[key] + ', ' : '') + v; }
    getResponseHeader(name) { name = _String(name || '').toLowerCase(); return hasOwn(this._responseHeaders, name) ? this._responseHeaders[name] : null; }
    getAllResponseHeaders() { var ks = keysOf(this._responseHeaders); var out = []; for (var i=0;i<ks.length;i++) out.push(ks[i] + ': ' + this._responseHeaders[ks[i]] + '\r\n'); return out.join(''); }
    overrideMimeType() { }
    abort() { if (this._sent) { this._aborted = true; this.readyState = 0; this.status = 0; this._fire('abort'); this._fire('loadend'); } }
    addEventListener(type, listener, options) { addListener(this, type, listener, options); }
    removeEventListener(type, listener, options) { removeListener(this, type, listener, options); }
    dispatchEvent(event) { return dispatchSynthetic(this, event); }
    send(body) {
      if (this.readyState !== 1 || this._sent) throw new _Error('send requires an opened request');
      this._sent = true;
      var opts = { method: this._method, headers: this._headers, body: body };
      var self = this;
      this._setReady(2); this._setReady(3);
      var p = requestOut(this._url, opts, this._method);
      p.then(function (resp) {
        if (self._aborted) return;
        self.status = resp.status; self.statusText = resp.statusText || ''; self.responseURL = resp.url; self._responseHeaders = resp._headersObj || Object.create(null);
        self.responseText = resp._body; self.response = self.responseType === 'json' ? tryParseJson(resp._body) : resp._body;
        self.readyState = 4; self._setReady(4); self._fire('load'); self._fire('loadend');
      }, function (err) {
        if (self._aborted) return;
        self.status = 0; self.statusText = ''; self.responseText = ''; self.response = ''; self.readyState = 4; self._setReady(4); self._fire('error'); self._fire('loadend');
      });
    }
    _setReady(state) { this.readyState = state; this._fire('readystatechange'); }
    _fire(type) { var ev = new EventFacade(type, { bubbles: false, cancelable: false }); ev.target = this; ev.currentTarget = this; var on = this['on' + type]; if (typeof on === 'function') { try { on.call(this, ev); } catch (e) { noteError(e); } } var ls = this._listeners[type]; if (ls) { var c = ls.slice(); for (var i=0;i<c.length;i++) { if (c[i].once) this.removeEventListener(type, c[i].listener, { capture: c[i].capture }); try { if (typeof c[i].listener === 'function') c[i].listener.call(this, ev); else if (c[i].listener && typeof c[i].listener.handleEvent === 'function') c[i].listener.handleEvent(ev); } catch (e2) { noteError(e2); } } } }
  }
  function tryParseJson(s) { try { return _JSON.parse(s); } catch (e) { return null; } }

  
  function getElementsByName(name, root) {
    name = _String(name == null ? '' : name); var out = [];
    var scope = root ? allDescendants(root) : allElements;
    for (var i=0;i<scope.length;i++) if ((readAttr(scope[i], 'name') || '') === name) out.push(scope[i]);
    return out;
  }
  function getElementsByTagNameImpl(root, tag) { return queryWithin(root, _String(tag == null ? '*' : tag).toLowerCase(), false); }
  function namedCollection(arr, nameFn) {
    for (var i=0;i<arr.length;i++) { var n = nameFn(arr[i]); if (n && arr[n] === undefined) arr[n] = arr[i]; }
    arr.namedItem = function (n) { return this[n] || null; };
    arr.item = function (i) { return this[i] || null; };
    return arr;
  }

  documentFacade = {
    nodeType: 9, nodeName: '#document', documentElement: null, body: null, head: null,
    title: '', readyState: 'complete', visibilityState: 'visible', hidden: false, activeElement: null,
    defaultView: null, 
    getElementById: function (id) { id = _String(id == null ? '' : id); var e = elementsById[id]; return e || null; },
    getElementsByName: function (name) { return getElementsByName(name, null); },
    getElementsByTagName: function (tag) { return getElementsByTagNameImpl(null, tag); },
    getElementsByClassName: function (cls) { return getElementsByNameWithClass(cls); },
    querySelector: function (sel) { return queryWithin(null, sel, true); },
    querySelectorAll: function (sel) { return queryWithin(null, sel, false); },
    createElement: function (tag) { return createElementFacade(tag); },
    createTextNode: function (text) { return { nodeType: 3, textContent: cleanString(_String(text == null ? '' : text), MAX_STRING), data: cleanString(_String(text == null ? '' : text), MAX_STRING) }; },
    createDocumentFragment: function () { return createElementFacade('#fragment'); },
    get forms() { return namedCollection(allElements.filter(function (e) { return e._tag === 'form'; }), function (f) { return readAttr(f, 'name') || readAttr(f, 'id'); }); },
    get images() { return namedCollection(allElements.filter(function (e) { return e._tag === 'img'; }), function (f) { return readAttr(f, 'name') || readAttr(f, 'id'); }); },
    get links() { return namedCollection(allElements.filter(function (e) { return e._tag === 'a'; }), function (f) { return readAttr(f, 'name') || readAttr(f, 'id'); }); },
    scripts: [],
    currentScript: null,
    addEventListener: function (type, listener, options) { addListener(documentFacade, type, listener, options); },
    removeEventListener: function (type, listener, options) { removeListener(documentFacade, type, listener, options); },
    dispatchEvent: function (event) { return dispatchSynthetic(documentFacade, event); },
    hasFocus: function () { return true; },
    focus: function () { }, blur: function () { },
    write: function () { }, writeln: function () { },
    _listeners: Object.create(null)
  };
  function getElementsByNameWithClass(cls) { var sel = '.' + _String(cls || '').trim().split(/\s+/).filter(Boolean).join('.'); return queryWithin(null, sel, false); }

  var createdCount = 0;
  function createElementFacade(tag) {
    tag = cleanString(tag == null ? '' : _String(tag), 64).toLowerCase();
    var spec = { key: '__created' + (++createdCount), tag: tag, attributes: {}, text: '' };
    var el = new Element(spec);
    
    allElements.push(el);
    el._disabled = false;
    return el;
  }

  
  function sameValue(a, b) {
    if (_Array.isArray(a) || _Array.isArray(b)) {
      if (!_Array.isArray(a) || !_Array.isArray(b) || a.length !== b.length) return false;
      for (var i=0;i<a.length;i++) if (a[i] !== b[i]) return false;
      return true;
    }
    return a === b;
  }
  function styleDelta(base, cur) {
    var out = {}; var seen = Object.create(null); var ks = keysOf(base); for (var i=0;i<ks.length;i++) seen[ks[i]] = true; var ks2 = keysOf(cur); for (var j=0;j<ks2.length;j++) seen[ks2[j]] = true; var all = keysOf(seen); var n=0;
    for (var k=0;k<all.length;k++) { var key = all[k]; var bv = hasOwn(base, key) ? base[key] : ''; var cv = hasOwn(cur, key) ? cur[key] : ''; if (bv !== cv) { out[key] = cleanString(cv, 512); n++; if (n >= 64) break; } }
    return out;
  }
  function elementDelta(base, el) {
    var out = {};
    var text = getText(el); if (text !== base.text) out.textContent = cleanString(text, MAX_STRING);
    if (el._innerHTML !== base.innerHTML) out.innerHTML = cleanString(el._innerHTML, MAX_STRING);
    var cls = readAttr(el, 'class') || ''; if (cls !== base.className) out.className = cleanString(cls, MAX_STRING);
    var hid = hasAttr(el, 'hidden'); if (hid !== base.hidden) out.hidden = hid;
    var sd = styleDelta(base.style, el._styleTarget); if (keysOf(sd).length) out.style = sd;
    return out;
  }
  function controlDelta(base, el) {
    var out = {};
    var v = controlValue(el); if (!sameValue(v, base.value)) { if (_Array.isArray(v)) { var arr = []; for (var i=0;i<v.length && i<128;i++) arr.push(cleanString(v[i], MAX_STRING)); out.value = arr; } else out.value = cleanString(v, MAX_STRING); }
    if (isCheckable(el)) { var ck = !!el._checked; if (ck !== base.checked) out.checked = ck; }
    var dis = !!el._disabled; if (dis !== base.disabled) out.disabled = dis;
    var cust = el._customValidity || ''; if (cust !== (base.customValidity || '')) out.customValidity = cleanString(cust, 1024);
    return out;
  }

  function trimResultToCap(result, cap) {
    if (cap < 16) cap = 16;
    var json;
    try { json = _stringify(result); } catch (e) { return '{"prevented":false,"controlMutations":{},"elementMutations":{},"errors":["result was not serialisable"]}'; }
    if (json.length <= cap) return json;
    
    var cloned = _parse(json); 
    var caps = [1024, 256, 64, 16];
    for (var c=0;c<caps.length;c++) { shortenStrings(cloned, caps[c]); try { json = _stringify(cloned); } catch (e2) { break; } if (json.length <= cap) return json; }
    
    cloned = { prevented: !!result.prevented, controlMutations: result.controlMutations || {}, elementMutations: {}, errors: result.errors || [] };
    if (result.navigation) cloned.navigation = result.navigation;
    if (result.detail !== undefined) cloned.detail = result.detail;
    if (result.timedOut) cloned.timedOut = true;
    shortenStrings(cloned, 64);
    
    if (_stringify(cloned).length > cap) { cloned.detail = undefined; delete cloned.detail; }
    if (_stringify(cloned).length > cap) { cloned.navigation = undefined; delete cloned.navigation; }
    if (_stringify(cloned).length > cap) {
      var keys = keysOf(cloned.controlMutations); for (var i=0;i<keys.length && _stringify(cloned).length > cap;i++) delete cloned.controlMutations[keys[i]];
    }
    if (_stringify(cloned).length > cap) { cloned.controlMutations = {}; cloned.errors = ['Output exceeded maxOutputChars']; }
    if (_stringify(cloned).length > cap) { cloned.errors = []; }
    return _stringify(cloned);
  }
  function shortenStrings(obj, max, depth) {
    if (!obj || depth > 6) return;
    if (typeof obj === 'string') return; 
    var keys = _Array.isArray(obj) ? obj.map(function (_, i) { return _String(i); }) : keysOf(obj);
    for (var i=0;i<keys.length;i++) { var k = keys[i]; var v = obj[k]; if (typeof v === 'string') { if (v.length > max) obj[k] = v.slice(0, max); } else if (v && typeof v === 'object') shortenStrings(v, max, (depth || 0) + 1); }
  }

  
  var registrationState = { errors: [], dirtyList: [], detail: undefined, detailSet: false, finalized: false, networkAllowed: false, networkCallbackPresent: false, requestCount: 0, maxRequests: 0, maxRequestBodyChars: 0, navigation: undefined };
  var currentDispatch = registrationState;

  function applyControlPatch(el, patch) {
    if (!el || !patch || typeof patch !== 'object') return;
    if (hasOwn(patch, 'disabled')) { el._disabled = !!patch.disabled; if (patch.disabled) el._a.disabled = ''; else delete el._a.disabled; }
    if (hasOwn(patch, 'value')) setControlValue(el, patch.value, true);
    if (hasOwn(patch, 'checked') && isCheckable(el)) { el._checked = !!patch.checked; resetRadioGroup(el, true); }
    if (hasOwn(patch, 'customValidity')) el._customValidity = patch.customValidity == null ? '' : cleanString(_String(patch.customValidity), 1024);
    if (hasOwn(patch, 'validity')) {
      if (patch.validity && typeof patch.validity === 'object') { var v = { valid: typeof patch.validity.valid === 'boolean' ? !!patch.validity.valid : true }; for (var i=0;i<VALIDITY_FIELDS.length;i++) { var f = VALIDITY_FIELDS[i]; if (patch.validity[f]) v[f] = true; } el._validity = v; }
      else el._validity = null;
    }
    el._validationMessage = validationMessageFor(el);
  }

  function resolveDispatchTarget(key, type, submitterKey) {
    var errors = [];
    var el = elementsByKey[key] || null;
    if (!el) { errors.push('Element not found: ' + cleanString(_String(key == null ? '' : key), 80)); return { target: null, submitter: null, errors: errors }; }
    var target = el; var submitter = null;
    if (type === 'submit') {
      if (el._tag === 'form') target = el;
      else if (isControlElement(el)) { var f = formOwner(el); if (f) { target = f; submitter = el; } else { errors.push('Submit event target is not associated with a form'); } }
      else { errors.push('Submit event target is not a form'); }
      if (submitterKey !== undefined && submitterKey !== null && submitterKey !== '') { var s = elementsByKey[submitterKey] || null; if (s && isControlElement(s)) submitter = s; else errors.push('Submitter not found: ' + cleanString(_String(submitterKey), 80)); }
    } else if (type === 'reset') {
      if (el._tag === 'form') target = el;
      else if (isControlElement(el)) { var rf = formOwner(el); if (rf) target = rf; else target = el; }
    }
    return { target: target, submitter: submitter, errors: errors };
  }

  function startDispatch(payload) {
    payload = payload || {};
    var d = { key: cleanString(_String(payload.key || ''), 128), type: payload.type, errors: [], dirtyList: [], detail: undefined, detailSet: false, navigation: undefined, prevented: false, event: null, target: null, submitter: null, finalized: false, networkAllowed: !!payload.allowNetwork, networkCallbackPresent: !!payload.networkCallbackPresent, requestCount: 0, maxRequests: limits.maxRequests, maxRequestBodyChars: limits.maxRequestBodyChars };
    currentDispatch = d;
    
    for (var ri=0;ri<allElements.length;ri++) if (isControlElement(allElements[ri])) allElements[ri]._validity = null;
    
    locationState.href = payload.pageUrl || locationState.href; 
    
    var controls = payload.controls || {}; var cks = keysOf(controls);
    for (var ck=0;ck<cks.length;ck++) { var key = cks[ck]; var el = elementsByKey[key]; if (!el || !isControlElement(el)) { d.errors.push('Control not found: ' + cleanString(_String(key), 80)); continue; } applyControlPatch(el, controls[key]); }
    var resolved = resolveDispatchTarget(d.key, d.type, payload.submitter);
    for (var re=0;re<resolved.errors.length;re++) d.errors.push(resolved.errors[re]);
    if (!resolved.target) { d.finalized = true; return _stringify({ ok: false }); }
    d.target = resolved.target; d.submitter = resolved.submitter;
    var cancelable = d.type === 'submit' || d.type === 'click' || d.type === 'reset';
    var ev = new EventFacade(d.type, { bubbles: true, cancelable: cancelable, submitter: d.submitter });
    d.event = ev;
    if (d.type === 'submit') { 
    }
    
    dispatchEventFacade(d.target, ev);
    return _stringify({ ok: true });
  }

  function finishDispatch() {
    var d = currentDispatch;
    if (!d || d === registrationState) return _stringify({ prevented: false, controlMutations: {}, elementMutations: {}, errors: ['No active dispatch'] });
    var controlMutations = Object.create(null); var elementMutations = Object.create(null);
    for (var di=0;di<d.dirtyList.length;di++) { var el = d.dirtyList[di]; if (el._key === '__proto__' || el._key === 'constructor' || el._key === 'prototype') continue; if (!el._base) continue; if (isControlElement(el)) { var cd = controlDelta(el._base, el); if (keysOf(cd).length) controlMutations[el._key] = cd; } var ed = elementDelta(el._base, el); if (keysOf(ed).length) elementMutations[el._key] = ed; }
    var result = { prevented: !!(d.event && d.event.defaultPrevented), controlMutations: controlMutations, elementMutations: elementMutations, errors: d.errors.slice() };
    if (d.detailSet) result.detail = d.detail;
    if (d.navigation !== undefined) result.navigation = d.navigation;
    if (d.type === 'reset' && !result.prevented && d.target && d.target._tag === 'form') {
      
      formReset(d.target, d);
      
      for (var ri=0;ri<d.dirtyList.length;ri++) { var el2 = d.dirtyList[ri]; if (isControlElement(el2)) { var cd2 = controlDelta(el2._base, el2); if (keysOf(cd2).length) controlMutations[el2._key] = cd2; else delete controlMutations[el2._key]; } var ed2 = elementDelta(el2._base, el2); if (keysOf(ed2).length) elementMutations[el2._key] = ed2; else delete elementMutations[el2._key]; }
    }
    var cap = limits.maxOutputChars;
    var json = trimResultToCap(result, cap);
    d.finalized = true;
    currentDispatch = registrationState;
    return json;
  }

  function formReset(form, d) {
    
    var controls = formControls(form);
    for (var i=0;i<controls.length;i++) { var c = controls[i]; markDirty(c); if (isSelectElement(c)) selectDefault(c); else if (isCheckable(c)) c._checked = hasAttr(c, 'checked'); else if (isTextAreaElement(c)) c._value = c._text; else if (isInputElement(c) || isButtonElement(c)) c._value = readAttr(c, 'value') || (isCheckable(c) ? 'on' : ''); }
  }
  function selectDefault(select) { var opts = optionList(select); select._multiple = hasAttr(select, 'multiple'); for (var i=0;i<opts.length;i++) opts[i]._selected = hasAttr(opts[i], 'selected'); initSelect(select); }

  function requestSubmitFacade(form, submitter) {
    if (!form || form._tag !== 'form') return false;
    var ev = new EventFacade('submit', { bubbles: true, cancelable: true, submitter: submitter || null });
    dispatchEventFacade(form, ev);
    return !ev.defaultPrevented;
  }

  
  var control = {
    compileHandlers: function () { return _stringify(compileHandlers()); },
    startDispatch: function (json) { return startDispatch(_parse(json)); },
    finishDispatch: function () { return finishDispatch(); },
    outputLimit: function () { return limits.maxOutputChars; },
    registrationErrors: function () { return _stringify({ errors: registrationState.errors.slice() }); },
    
    hostFetch: null
  };

  
  

  
  var positional = [];
  for (var ei=0;ei<elementSpecs.length;ei++) {
    var espec = elementSpecs[ei];
    var eel = new Element(espec);
    positional.push(eel);
    allElements.push(eel);
    if (!hasOwn(elementsByKey, eel._key)) elementsByKey[eel._key] = eel;
    var eid = readAttr(eel, 'id'); if (eid && !hasOwn(elementsById, eid)) elementsById[eid] = eel;
  }
  var firstByKey = Object.create(null);
  for (var fi=0;fi<positional.length;fi++) if (!hasOwn(firstByKey, positional[fi]._key)) firstByKey[positional[fi]._key] = positional[fi];
  for (var li=0;li<positional.length;li++) {
    var lsp = elementSpecs[li]; var childEl = positional[li];
    var parentEl = null;
    if (lsp && lsp.parent) { parentEl = firstByKey[_String(lsp.parent)] || null; if (parentEl === childEl) parentEl = null; }
    childEl._parent = parentEl;
    if (parentEl) parentEl._children.push(childEl);
  }
  
  var bodyEl = new Element({ key: '__body', tag: 'body', attributes: {}, text: '' });
  var htmlEl = new Element({ key: '__html', tag: 'html', attributes: {}, text: '' });
  htmlEl._children.push(bodyEl); bodyEl._parent = htmlEl;
  for (var ti=0;ti<positional.length;ti++) if (!positional[ti]._parent) { positional[ti]._parent = bodyEl; bodyEl._children.push(positional[ti]); }
  documentFacade.body = bodyEl; documentFacade.documentElement = htmlEl; documentFacade.head = new Element({ key: '__head', tag: 'head', attributes: {}, text: '' }); documentFacade.head._parent = htmlEl; htmlEl._children.unshift(documentFacade.head);
  
  for (var di2=0;di2<positional.length;di2++) positional[di2]._disabled = computeDisabled(positional[di2]);
  for (var si2=0;si2<positional.length;si2++) if (isSelectElement(positional[si2])) initSelect(positional[si2]);
  
  for (var ni=0;ni<positional.length;ni++) if (positional[ni]._tag === 'form') {
    var form = positional[ni]; var cs = formControls(form);
    for (var ci=0;ci<cs.length;ci++) { var cn = readAttr(cs[ci], 'name') || readAttr(cs[ci], 'id'); if (cn && !(cn in form)) { try { form[cn] = cs[ci]; } catch (e) { } } }
  }
  
  function queueMicrotaskFacade(cb) { if (typeof cb !== 'function') throw new _TypeError('queueMicrotask requires a function'); _Promise.resolve().then(cb); }

  documentFacade.defaultView = globalThis;
  globalThis.window = globalThis;
  globalThis.self = globalThis;
  globalThis.document = documentFacade;
  globalThis.location = locationFacade;
  globalThis.history = historyFacade;
  globalThis.navigator = { userAgent: 'HyperSpace isolated form executor', appName: 'HyperSpace', platform: '', language: 'en', languages: ['en'], cookieEnabled: false, onLine: true, maxTouchPoints: 0 };
  globalThis.screen = { width: 0, height: 0, availWidth: 0, availHeight: 0, colorDepth: 24, pixelDepth: 24 };
  globalThis.performance = { now: function () { return 0; } };
  globalThis.console = { log: function () { }, info: function () { }, debug: function () { }, warn: function () { }, error: function () { }, trace: function () { }, dir: function () { }, group: function () { }, groupEnd: function () { } };
  globalThis.queueMicrotask = queueMicrotaskFacade;
  globalThis.Event = EventFacade;
  globalThis.CustomEvent = CustomEventFacade;
  globalThis.KeyboardEvent = KeyboardEventFacade;
  globalThis.MouseEvent = MouseEventFacade;
  globalThis.InputEvent = InputEventFacade;
  globalThis.FormData = FormDataFacade;
  globalThis.URLSearchParams = URLSearchParamsFacade;
  globalThis.Response = ResponseFacade;
  globalThis.XMLHttpRequest = XMLHttpRequestFacade;
  globalThis.fetch = fetchFacade;
  globalThis.addEventListener = function (type, listener, options) { addListener(windowPseudo, type, listener, options); };
  globalThis.removeEventListener = function (type, listener, options) { removeListener(windowPseudo, type, listener, options); };
  globalThis.dispatchEvent = function (event) { return dispatchSynthetic(windowPseudo, event); };
  globalThis.focus = function () { };
  globalThis.blur = function () { };
  globalThis.getComputedStyle = function (el) { return el && el.style ? el.style : {}; };
  globalThis.requestAnimationFrame = undefined;
  globalThis.cancelAnimationFrame = undefined;
  globalThis.setTimeout = undefined;
  globalThis.clearTimeout = undefined;
  globalThis.setInterval = undefined;
  globalThis.clearInterval = undefined;
  globalThis.localStorage = undefined;
  globalThis.sessionStorage = undefined;
  

  function compileHandlers() {
    var errors = [];
    if (payload.truncated) { errors.push('Execution snapshot is truncated; scripts and inline handlers were not run.'); return { errors: errors }; }
    var handlers = payload.handlers || [];
    for (var hi=0;hi<handlers.length;hi++) {
      var h = handlers[hi];
      var el2 = elementsByKey[_String(h.key || '')];
      if (!el2) continue;
      var evName = _String(h.event || '').toLowerCase();
      if (!/^[a-z][a-z0-9_-]*$/.test(evName)) { errors.push('Inline handler has an invalid event name.'); if (errors.length >= MAX_ERRORS) break; continue; }
      var code = _String(h.code || '');
      if (!code.trim()) continue;
      var fn;
      try { fn = _eval('(function (event) {\n' + code + '\n})'); }
      catch (err) { if (isResourceError(err)) throw err; errors.push('on' + evName + ' handler: ' + errorToString(err)); if (errors.length >= MAX_ERRORS) break; continue; }
      if (typeof fn !== 'function') { errors.push('on' + evName + ' handler did not compile.'); continue; }
      if (!el2._inline[evName]) el2._inline[evName] = fn; 
    }
    return { errors: errors };
  }

  return control;

})
`;De();let U={memoryBytes:67108864,stackBytes:524288,interruptMs:1e3,registrationMs:1e3,eventMs:1500,maxOutputChars:65536,maxEvents:64,maxRequests:8,maxRequestBodyChars:32768,maxResponseChars:65536,maxScriptBytes:524288},W=5e3,Ve=2048,He=4096,Ue=4096,G=2048,We=4096,K=/* @__PURE__ */ new Set([`__proto__`,`constructor`,`prototype`]),Ge=new TextEncoder,Ke=e=>Ge.encode(e).length;function q(e){return typeof e==`number`&&Number.isFinite(e)&&e>0}function qe(e){let t=e??{},n=q(t.interruptMs)?Math.floor(t.interruptMs):U.interruptMs,r={memoryBytes:q(t.memoryBytes)?Math.floor(t.memoryBytes):U.memoryBytes,stackBytes:q(t.stackBytes)?Math.floor(t.stackBytes):U.stackBytes,interruptMs:n,registrationMs:q(t.registrationMs)?Math.floor(t.registrationMs):n,eventMs:q(t.eventMs)?Math.floor(t.eventMs):n,maxOutputChars:q(t.maxOutputChars)?Math.floor(t.maxOutputChars):U.maxOutputChars,maxEvents:q(t.maxEvents)?Math.floor(t.maxEvents):U.maxEvents,maxRequests:q(t.maxRequests)?Math.floor(t.maxRequests):U.maxRequests,maxRequestBodyChars:q(t.maxRequestBodyChars)?Math.floor(t.maxRequestBodyChars):U.maxRequestBodyChars,maxResponseChars:q(t.maxResponseChars)?Math.floor(t.maxResponseChars):U.maxResponseChars,maxScriptBytes:q(t.maxScriptBytes)?Math.floor(t.maxScriptBytes):U.maxScriptBytes};return!q(t.registrationMs)&&!q(t.interruptMs)&&(r.registrationMs=U.registrationMs),!q(t.eventMs)&&!q(t.interruptMs)&&(r.eventMs=U.eventMs),r.memoryBytes=Math.min(r.memoryBytes,0x7fffffff),r.stackBytes=Math.min(r.stackBytes,0x7fffffff),r}let Je;async function Ye(){Je||=ze(Re);try{return await Je}catch(e){throw Je=void 0,e}}function Xe(e,t=300){return e.length>t?e.slice(0,t):e}function J(e){return Xe(e.replace(/[\r\n]+/g,` `).replace(/\s+/g,` `).trim(),300)}function Y(e,t,n=40){let r=J(t);r&&(e.length>=n?e[n-1]!==`Further errors suppressed.`&&(e[n-1]=`Further errors suppressed.`):e.push(r))}function X(e){if(e instanceof Error)return J(`${e.name}: ${e.message}`);if(typeof e==`string`)return J(e);try{return J(String(e))}catch{return`Error: <unprintable exception>`}}function Ze(e,t){try{let n=e.typeof(t);if(n===`string`){let n=J(e.getString(t));return{text:n,resource:Qe(n)}}let r=``,i=``,a=e.getProp(t,`name`);try{e.typeof(a)===`string`&&(r=e.getString(a))}finally{a.dispose()}let o=e.getProp(t,`message`);try{e.typeof(o)===`string`&&(i=e.getString(o))}finally{o.dispose()}let s=J(r&&i?`${r}: ${i}`:i||r||(n===`undefined`?`undefined`:`Uncaught ${n} exception`));return{text:s,resource:Qe(s)}}catch{return{text:`Error: <unreadable exception>`,resource:!1}}}function Qe(e){let t=e.toLowerCase();return t.includes(`interrupted`)||t.includes(`out of memory`)||t.includes(`stack overflow`)||t.includes(`allocation failed`)||t.includes(`maximum call stack`)}var Z=class extends Error{timedOut;constructor(e,t){super(e),this.timedOut=t,this.name=`ResourceLimitError`}};function $e(e){try{e.alive&&e.dispose()}catch{}}function et(e){if(e.dead)return;e.dead=!0,e.deadline=1/0;let t=e.currentDispatch;if(t){t.alive=!1;for(let e of t.deferreds)$e(e);t.deferreds.clear(),t.pending=0,nt(t)}for(let t of e.pendingDeferreds)$e(t);if(e.pendingDeferreds.clear(),e.control){try{e.control.alive&&e.control.dispose()}catch{}e.control=void 0}if(e.context){try{e.context.alive&&e.context.dispose()}catch{}e.context=void 0}if(e.runtime){try{e.runtime.alive&&e.runtime.dispose()}catch{}e.runtime=void 0}}function tt(e){if(e.disposed)return;e.disposed=!0;let t=[...e.disposeWaiters];e.disposeWaiters.clear();for(let e of t)try{e()}catch{}et(e)}function nt(e){let t=[...e.activity];e.activity.clear();for(let e of t)try{e()}catch{}}function rt(e,t){e.deadline=t}async function it(e,t,n,r){if(e.disposed||e.dead)throw new Z(`Executor disposed`,!1);let i=n-Date.now();if(i<=0)throw new Z(`Execution timed out`,!0);let a,o;Promise.resolve(t).then(()=>void 0,()=>void 0);try{return await Promise.race([t,new Promise((t,n)=>{a=setTimeout(()=>n(new Z(`${r} timed out`,!0)),Math.max(0,i)),o=()=>n(new Z(`Executor disposed`,!1)),e.disposeWaiters.add(o)})])}finally{a!==void 0&&clearTimeout(a),o&&e.disposeWaiters.delete(o)}}function at(e,t){let n=[],r=!!e?.truncated;r&&Y(n,`Execution snapshot is truncated; scripts and inline handlers were not run.`);let i=Array.isArray(e?.elements)?e.elements:[];Array.isArray(e?.elements)||(Y(n,`Execution elements are unavailable; behaviour disabled.`),r=!0);let a=[];i.length>W&&(r=!0,Y(n,`Execution has ${i.length} elements; behaviour disabled above ${W}.`));for(let e of i.slice(0,W)){if(!e||typeof e!=`object`){r=!0;continue}let t=typeof e.key==`string`?e.key:``,i=typeof e.tag==`string`?e.tag.toLowerCase():``;if(!t||t.length>128||K.has(t)||!i||i.length>64){r=!0;continue}let o=typeof e.parent==`string`&&e.parent.length<=128?e.parent:void 0,s=e.attributes&&typeof e.attributes==`object`?e.attributes:{},c=Object.keys(s),l={};c.length>128&&(r=!0,Y(n,`An element has too many attributes; behaviour disabled.`));for(let e of c.slice(0,128)){let t=e.toLowerCase();if(!t||t.length>128){r=!0;continue}let i=s[e],a=typeof i==`string`?i:String(i??``);a.length>Ve?(r=!0,Y(n,`An attribute exceeded the executor size limit; behaviour disabled.`),l[t]=a.slice(0,Ve)):l[t]=a}let u=typeof e.text==`string`?e.text:String(e.text??``),d=u.length>He?(r=!0,u.slice(0,He)):u;u.length>He&&Y(n,`Element text exceeded the executor size limit; behaviour disabled.`),a.push({key:t,tag:i,...o?{parent:o}:{},attributes:l,text:d})}a.length!==i.slice(0,W).length&&(r=!0);let o=Array.isArray(e?.handlers)?e.handlers:[],s=[];Array.isArray(e?.handlers)||(Y(n,`Execution handlers are unavailable; behaviour disabled.`),r=!0),o.length>400&&(r=!0,Y(n,`Execution has ${o.length} inline handlers; behaviour disabled above 400.`));for(let e of o.slice(0,400)){if(!e||typeof e!=`object`){r=!0;continue}let t=typeof e.key==`string`?e.key:``;if(K.has(t)){r=!0;continue}let i=typeof e.event==`string`?e.event.toLowerCase():``,a=typeof e.code==`string`?e.code:``;!t||t.length>128||!/^[a-z][a-z0-9_-]{0,63}$/.test(i)?r=!0:a.length>16384?(r=!0,Y(n,`An inline handler exceeded the executor size limit; behaviour disabled.`)):s.push({key:t,event:i,code:a})}return s.length!==o.slice(0,400).length&&(r=!0),{payload:{elements:a,handlers:s,truncated:r},errors:n}}function ot(e,t,n){let r=e.context,i=e.control;if(!r||!i||!r.alive||!i.alive)throw new Z(`Executor context is unavailable`,!1);let a=r.getProp(i,t),o;try{n!==void 0&&(o=r.newString(n));let e=o===void 0?r.callFunction(a,i):r.callFunction(a,i,o);if(e.error){let t=Ze(r,e.error);throw e.error.dispose(),t.resource?new Z(t.text,t.text.toLowerCase().includes(`interrupted`)):Error(t.text)}try{if(r.typeof(e.value)!==`string`)throw Error(`Executor control ${t} did not return a string`);return r.getString(e.value)}finally{e.value.dispose()}}finally{a.dispose(),o&&o.dispose()}}function st(e,t,n,r,i){let a=e.runtime,o=e.context;if(!a||!o)throw new Z(`Executor context is unavailable`,!1);let s=0;for(;;){if(e.disposed||e.dead||i&&!i.alive)throw new Z(`Executor disposed`,!1);if(Date.now()>=t)throw new Z(`Execution timed out`,!0);if(!a.hasPendingJob())return;if(s>=1e4)throw new Z(`Pending job limit exceeded`,!1);let c=a.executePendingJobs();if(`error`in c&&c.error){let e=Ze(o,c.error);if(c.error.dispose(),e.resource)throw new Z(e.text,e.text.toLowerCase().includes(`interrupted`));Y(r,`${n===`registration`?`Script`:`Handler`} async error: ${e.text}`),s++;continue}let l=`value`in c?Number(c.value):0;if(!Number.isFinite(l)||l<=0)return;s+=l}}function ct(e){return!!(e.runtime&&e.context&&e.control&&!e.dead&&!e.disposed)}function lt(e,t,n){let r=[];if(Array.isArray(t.scripts))for(let e of t.scripts)e&&typeof e==`object`&&r.push(e);return Array.isArray(e.scripts)&&e.scripts.forEach((e,t)=>{typeof e==`string`&&r.push({id:`extra-${t+1}`,code:e})}),r}function ut(e){if(e==null)return!0;let t=String(e).trim().toLowerCase();return!t||[`text/javascript`,`application/javascript`,`application/ecmascript`,`text/ecmascript`,`javascript`,`ecmascript`].includes(t)}function dt(e,t,n,r,i){if(!e)return n;try{return!!e(t)}catch(e){return Y(r,`Script ${i}: allowScript failed (${X(e)})`),!1}}let ft=`Execution failed: `;async function pt(e){let t=[],n=Date.now()+e.limits.registrationMs;rt(e,n);try{let r=await Ye();if(e.disposed||e.dead)throw new Z(`Executor disposed`,!1);let i=r.newRuntime();e.runtime=i,i.setMemoryLimit(e.limits.memoryBytes),i.setMaxStackSize(e.limits.stackBytes),i.setInterruptHandler(()=>Date.now()>=e.deadline);let a=i.newContext({intrinsics:{...ge,BigInt:!0,Eval:!0,Proxy:!0}});e.context=a;let o=at(e.execution,e.limits);for(let e of o.errors)Y(t,e);let s={elements:o.payload.elements,handlers:o.payload.handlers,truncated:o.payload.truncated,limits:{maxOutputChars:e.limits.maxOutputChars,maxRequests:e.limits.maxRequests,maxRequestBodyChars:e.limits.maxRequestBodyChars,maxResponseChars:e.limits.maxResponseChars},pageUrl:``},c=`(${Be})(${JSON.stringify(s)})`,l=a.evalCode(c,`hyperspace-bootstrap.js`,{type:`global`});if(l.error){let e=Ze(a,l.error);throw l.error.dispose(),new Z(`bootstrap failed (${e.text})`,e.resource&&e.text.toLowerCase().includes(`interrupted`))}e.control=l.value,vt(e),o.payload.truncated?Array.isArray(e.execution.scripts)&&e.execution.scripts.length:await ht(e,o.errors,t,n),st(e,n,`registration`,t);let u=mt(ot(e,`registrationErrors`),`registrationErrors`);if(Array.isArray(u.errors))for(let e of u.errors)typeof e==`string`&&Y(t,e);if(Date.now()>=n)throw new Z(`Execution timed out`,!0);let d=mt(ot(e,`compileHandlers`),`compileHandlers`);if(Array.isArray(d.errors))for(let e of d.errors)typeof e==`string`&&Y(t,e);if(Date.now()>=n)throw new Z(`Execution timed out`,!0);return e.ready={errors:t.slice(0,40)},e.deadline=1/0,e.ready}catch(n){let r=n instanceof Z?n:void 0,i=X(n),a=r?.timedOut===!0||/interrupt|timed out/i.test(i),o=r?a?`Registration timed out: ${i}`:`Registration exceeded a resource limit: ${i}`:`${ft}${i}`;et(e),e.fatal=J(o),e.fatalTimeout=a;let s=t.slice(0,40);return Y(s,o),e.ready={errors:s,fatal:e.fatal},e.ready}}function mt(e,t){try{return JSON.parse(e)}catch{throw Error(`Executor control ${t} returned invalid JSON`)}}async function ht(e,t,n,r){let i=e.context,a=e.options,o=a.allowScript,s=lt(a,e.execution,n);s.length>64&&Y(n,`Execution has ${s.length} scripts; only the first 64 were considered.`);let c=0,l=s.slice(0,64);for(let t=0;t<l.length;t++){if(e.disposed||e.dead)throw new Z(`Executor disposed`,!1);if(Date.now()>=r)throw new Z(`Execution timed out`,!0);let s=l[t],u=J(typeof s.id==`string`&&s.id?s.id:`${t+1}`).slice(0,80),d=typeof s.src==`string`&&s.src.trim()?s.src:void 0,f=d===void 0,p=s.type;if(!ut(p)){typeof p==`string`&&p.trim().toLowerCase()===`module`?Y(n,`Script ${u}: module scripts are not supported; skipped.`):Y(n,`Script ${u}: unsupported type ${J(String(p))}; skipped.`);continue}let m=typeof s.code==`string`?s.code:void 0,h=m,g=!1;if(!f){if(typeof a.fetchScript==`function`){let t;try{t=await it(e,Promise.resolve(a.fetchScript(d)),r,`Script ${u} fetch`)}catch(e){if(e instanceof Z)throw e;Y(n,`Script ${u}: fetch failed (${X(e)})`);continue}if(e.disposed||e.dead)throw new Z(`Executor disposed`,!1);if(Date.now()>=r)throw new Z(`Execution timed out`,!0);if(typeof t!=`string`){Y(n,`Script ${u}: fetchScript did not return source text`);continue}h=t,g=!0}else if(m===void 0){Y(n,`Script ${u}: external script has no fetchScript; skipped.`);continue}}if(!h||!h.trim())continue;let _=Ke(h),v=f||g;if(!dt(o,{...d===void 0?{}:{src:d},inline:f,bytes:_},v,n,u))continue;if(c+_>e.limits.maxScriptBytes){Y(n,`Script ${u}: script byte budget exceeded (${e.limits.maxScriptBytes} bytes); skipped.`);continue}if(c+=_,Date.now()>=r)throw new Z(`Execution timed out`,!0);let y=i.evalCode(h,`script-${u}.js`,{type:`global`});if(y.error){let e=Ze(i,y.error);if(y.error.dispose(),e.resource)throw new Z(`Script ${u}: ${e.text}`,e.text.toLowerCase().includes(`interrupted`));Y(n,`Script ${u}: ${e.text}`)}else y.value.dispose();if(st(e,r,`registration`,n),Date.now()>=r)throw new Z(`Execution timed out`,!0)}}function gt(e,t,n){if(!e||typeof e!=`object`)return{ok:!1,error:`Request was not an object`};let r=e;if(typeof r.url!=`string`)return{ok:!1,error:`Request URL must be a string`};if(r.url.length>G)return{ok:!1,error:`Request URL exceeds ${G} characters`};let i;try{i=t.options.baseUrl?new URL(r.url,t.options.baseUrl):new URL(r.url)}catch{return{ok:!1,error:t.options.baseUrl?`Request URL could not be resolved`:`Request URL must be absolute`}}if(i.protocol!==`http:`&&i.protocol!==`https:`)return{ok:!1,error:`Only http(s) network requests are allowed`};if(i.href.length>G)return{ok:!1,error:`Request URL exceeds ${G} characters`};let a=typeof r.method==`string`?r.method.toUpperCase():`GET`;if(a!==`GET`&&a!==`POST`)return{ok:!1,error:`Only GET and POST requests are allowed`};let o={};if(r.headers!==void 0){if(!r.headers||typeof r.headers!=`object`||Array.isArray(r.headers))return{ok:!1,error:`Request headers must be an object`};let e=Object.entries(r.headers);if(e.length>96)return{ok:!1,error:`Request has more than 96 headers`};for(let[t,n]of e){if(!t||t.length>256||/[\r\n]/.test(t))return{ok:!1,error:`Invalid request header name`};if(typeof n!=`string`)return{ok:!1,error:`Request header ${t} must be a string`};if(n.length>Ue||/[\r\n]/.test(n))return{ok:!1,error:`Request header ${t} is too large or contains a newline`};o[t]=n}}let s;if(r.body!==void 0){if(typeof r.body!=`string`)return{ok:!1,error:`Request body must be a string`};if(r.body.length>t.limits.maxRequestBodyChars)return{ok:!1,error:`Request body exceeds ${t.limits.maxRequestBodyChars} characters`};s=r.body}return{ok:!0,req:{url:i.href,method:a,headers:o,...s===void 0?{}:{body:s}}}}function _t(e,t,n){if(!e||typeof e!=`object`)return{ok:!1,error:`Network callback did not return a response object`};let r=e,i=typeof r.status==`number`?r.status:Number(r.status);if(!Number.isFinite(i))return{ok:!1,error:`Network response status must be a number`};let a=Math.trunc(i);if(a<0||a>599)return{ok:!1,error:`Network response status is out of range`};let o=typeof r.ok==`boolean`?r.ok:a>=200&&a<300,s=typeof r.url==`string`&&r.url.length<=G?r.url:t.url,c={};if(r.headers!==void 0){if(!r.headers||typeof r.headers!=`object`||Array.isArray(r.headers))return{ok:!1,error:`Network response headers must be an object`};let e=Object.entries(r.headers);if(e.length>96)return{ok:!1,error:`Network response has more than 96 headers`};for(let[t,n]of e){if(!t||t.length>256||/[\r\n]/.test(t))return{ok:!1,error:`Invalid network response header name`};if(typeof n!=`string`)return{ok:!1,error:`Network response header ${t} must be a string`};if(n.length>Ue||/[\r\n]/.test(n))return{ok:!1,error:`Network response header ${t} is too large or contains a newline`};c[t]=n}}return typeof r.body==`string`?r.body.length>n.limits.maxResponseChars?{ok:!1,error:`Network response body exceeds ${n.limits.maxResponseChars} characters`}:{ok:!0,response:{status:a,ok:o,url:s,headers:c,body:r.body}}:{ok:!1,error:`Network response body must be a string`}}function vt(e){let t=e.context,n=e.control;if(!t||!n)throw Error(`Cannot install network bridge before bootstrap`);let r=t.newFunction(`hostFetch`,t=>{let n=e.context;if(!n||!n.alive||e.dead||e.disposed)throw Error(`Executor is not available`);let r=n.newPromise(),i;try{n.typeof(t)===`string`&&(i=n.getString(t))}catch{return r.resolve(yt(n,{ok:!1,error:`Request could not be read`})),r.handle.dispose?.(),r.handle}let a=e.currentDispatch,o=t=>{if(!e.context||!e.context.alive||e.dead||e.disposed||!a?.alive){$e(r);return}let i;try{i=n.newString(JSON.stringify(t)),r.resolve(i)}catch{try{r.resolve(n.newString(JSON.stringify({ok:!1,error:`Network bridge failed`})))}catch{$e(r);return}}finally{if(i)try{i.dispose()}catch{}}a&&(a.pending=Math.max(0,a.pending-1),a.deferreds.delete(r),e.pendingDeferreds.delete(r),nt(a))},s=e=>(o({ok:!1,error:e}),r.handle);if(i===void 0)return s(`Request could not be read`);if(!a||!a.alive||!a.allowNetwork||!a.callback)return s(`Network access is not available`);if(a.requests.length>=e.limits.maxRequests)return Y(a.errors,`Network request limit of ${e.limits.maxRequests} exceeded; request skipped.`),s(`Network request limit of ${e.limits.maxRequests} exceeded`);let c;try{c=JSON.parse(i)}catch{return Y(a.errors,`Network request could not be decoded; skipped.`),s(`Network request could not be decoded`)}let l=gt(c,e,a);if(!l.ok)return Y(a.errors,`Network request rejected: ${l.error}`),s(l.error);let u=l.req;return a.requests.push(u),a.exchanges.push({request:u}),a.pending++,a.deferreds.add(r),e.pendingDeferreds.add(r),xt(e,a,u,o).catch(e=>{a.alive&&Y(a.errors,`Network request failed: ${X(e)}`),o({ok:!1,error:`Network request failed`})}),r.handle});try{t.setProp(n,`hostFetch`,r)}finally{r.dispose()}}function yt(e,t){return e.newString(JSON.stringify(t))}function bt(e,t,n,r){let i=e.exchanges.find(e=>e.request===t)??e.exchanges.find(e=>e.request.url===t.url&&!e.response&&!e.error);if(i){if(n){let e=n.body.length>We?`${n.body.slice(0,We)}…`:n.body;i.response={...n,body:e}}r&&(i.error=r)}}async function xt(e,t,n,r){let i=t.callback,a;try{a=await i(n)}catch(e){let i=`Network request to ${Xe(n.url,120)} failed: ${X(e)}`;Y(t.errors,i),bt(t,n,void 0,J(`Network request failed: ${X(e)}`)),r({ok:!1,error:J(`Network request failed: ${X(e)}`)});return}if(!t.alive||e.dead||e.disposed)return;let o=_t(a,n,e);if(o.ok)bt(t,n,o.response),r({ok:!0,response:o.response});else{let e=`Network response from ${Xe(n.url,120)} rejected: ${o.error}`;Y(t.errors,e),bt(t,n,void 0,o.error),r({ok:!1,error:o.error})}}function St(e,t=65536){return Math.min(t,Math.max(1024,e.maxOutputChars))}function Ct(e,t,n,r){if(!e||typeof e!=`object`||Array.isArray(e)){Y(n,`Control ${r}: patch must be an object; ignored.`);return}let i=e,a={},o=St(t);if(`value`in i){let e=i.value;if(typeof e==`string`)a.value=e.length>o?e.slice(0,o):e;else if(Array.isArray(e)){let t=[];for(let i of e.slice(0,256))typeof i==`string`?t.push(i.length>o?i.slice(0,o):i):Y(n,`Control ${r}: option values must be strings; invalid entry ignored.`);a.value=t,e.length>256&&Y(n,`Control ${r}: option value list truncated to 256 entries.`)}else Y(n,`Control ${r}: value must be a string or string array; ignored.`)}if(`checked`in i&&(typeof i.checked==`boolean`?a.checked=i.checked:Y(n,`Control ${r}: checked must be boolean; ignored.`)),`disabled`in i&&(typeof i.disabled==`boolean`?a.disabled=i.disabled:Y(n,`Control ${r}: disabled must be boolean; ignored.`)),`customValidity`in i&&(typeof i.customValidity==`string`?a.customValidity=i.customValidity.length>1024?i.customValidity.slice(0,1024):i.customValidity:i.customValidity===void 0?a.customValidity=``:Y(n,`Control ${r}: customValidity must be a string; ignored.`)),`validity`in i&&i.validity!==void 0){let e=i.validity;if(!e||typeof e!=`object`||Array.isArray(e))Y(n,`Control ${r}: validity must be an object; ignored.`);else{let t=e;if(typeof t.valid!=`boolean`)Y(n,`Control ${r}: validity.valid must be boolean; ignored.`);else{let e={valid:t.valid};for(let n of[`valueMissing`,`typeMismatch`,`patternMismatch`,`tooLong`,`tooShort`,`rangeUnderflow`,`rangeOverflow`,`stepMismatch`,`badInput`])typeof t[n]==`boolean`&&t[n]&&(e[n]=!0);a.validity=e}}}else`validity`in i&&i.validity===void 0&&(a.validity=void 0);return a}function wt(e,t,n){if(e===void 0)return;if(!e||typeof e!=`object`||Array.isArray(e)){Y(n,`Dispatch controls must be an object keyed by control key; ignored.`);return}let r=e,i=Object.keys(r),a={},o=W;i.length>o&&Y(n,`Dispatch controls exceed ${o} entries; extras ignored.`);for(let e of i.slice(0,o)){if(!e||e.length>128||K.has(e)){Y(n,`A dispatch control key is invalid; ignored.`);continue}let i=Ct(r[e],t,n,e);i&&(a[e]=i)}return a}function Tt(e,t,n,r,i){let a=wt(n?.controls,r,i),o=typeof n?.submitter==`string`&&n.submitter.length<=128?n.submitter:void 0;n?.submitter!==void 0&&o===void 0&&Y(i,`Dispatch submitter must be a control key string; ignored.`);let s=typeof n?.network==`function`,c=n?.allowNetwork===!0&&s;return n?.allowNetwork===!0&&!s&&Y(i,`Network access was requested but no network callback was provided; it remains blocked.`),JSON.stringify({key:e,type:t,...a?{controls:a}:{},...o===void 0?{}:{submitter:o},allowNetwork:c,networkCallbackPresent:s})}function Et(e){return JSON.parse(JSON.stringify(e))}function Dt(e,t,n=0){if(typeof e==`string`)return e.length>t?e.slice(0,t):e;if(Array.isArray(e))return e.slice(0,256).map(e=>Dt(e,t,n+1));if(e&&typeof e==`object`&&n<6){let r={};for(let[i,a]of Object.entries(e))r[Xe(i,128)]=Dt(a,t,n+1);return r}return e}function Q(e,t){(!Number.isFinite(t)||t<=0)&&(t=U.maxOutputChars);let n=e=>{try{return JSON.stringify(e).length}catch{return 1/0}};if(n(e)<=t)return e;let r=Et(e);for(let e of[1024,256,64,16])if(r=Dt(r,e),n(r)<=t)return r;let i=`Output exceeded maxOutputChars; some mutations were omitted.`;if(r.detail=void 0,delete r.detail,n(r)<=t)return r;let a=e=>{for(;n(r)>t&&e(););};return a(()=>{let e=Object.keys(r.elementMutations).sort();return e.length?(delete r.elementMutations[e[e.length-1]],!0):!1}),n(r)>t&&(r.errors=[...r.errors,i]),n(r)>t&&(r.elementMutations={}),a(()=>{let e=Object.keys(r.controlMutations).sort();return e.length?(delete r.controlMutations[e[e.length-1]],!0):!1}),n(r)>t&&(r.controlMutations={}),a(()=>{let e=r.requests.findIndex(e=>e.body!==void 0&&e.body.length>64);return e<0?!1:(r.requests[e]={...r.requests[e],body:r.requests[e].body.slice(0,64)},!0)}),n(r)>t&&(r.errors=[i]),n(r)>t&&(r.requests=r.requests.map(e=>({url:e.url.slice(0,64),method:e.method,headers:{},...e.body===void 0?{}:{body:e.body.slice(0,32)}}))),n(r)>t&&(r.requests=[],r.errors=[i]),n(r)>t&&(r.elementMutations={},r.controlMutations={},r.errors=[]),n(r)>t?{prevented:r.prevented,controlMutations:{},elementMutations:{},requests:[],errors:[]}:r}function Ot(e,t){if(!e||typeof e!=`object`||Array.isArray(e))return{};let n={},r=St(t);for(let[t,i]of Object.entries(e).slice(0,W)){if(!t||t.length>128||K.has(t)||!i||typeof i!=`object`||Array.isArray(i))continue;let e=i,a={};if(typeof e.textContent==`string`&&(a.textContent=e.textContent.length>r?e.textContent.slice(0,r):e.textContent),typeof e.innerHTML==`string`&&(a.innerHTML=e.innerHTML.length>r?e.innerHTML.slice(0,r):e.innerHTML),typeof e.className==`string`&&(a.className=e.className.length>r?e.className.slice(0,r):e.className),typeof e.hidden==`boolean`&&(a.hidden=e.hidden),e.style&&typeof e.style==`object`&&!Array.isArray(e.style)){let t={};for(let[n,r]of Object.entries(e.style).slice(0,128))n.length<=128&&typeof r==`string`&&(t[n]=r.length>512?r.slice(0,512):r);Object.keys(t).length&&(a.style=t)}Object.keys(a).length&&(n[t]=a)}return n}function kt(e,t){if(!e||typeof e!=`object`||Array.isArray(e))return{};let n={},r=St(t);for(let[t,i]of Object.entries(e).slice(0,W)){if(!t||t.length>128||K.has(t)||!i||typeof i!=`object`||Array.isArray(i))continue;let e=i,a={};typeof e.value==`string`?a.value=e.value.length>r?e.value.slice(0,r):e.value:Array.isArray(e.value)&&(a.value=e.value.slice(0,256).filter(e=>typeof e==`string`).map(e=>e.length>r?e.slice(0,r):e)),typeof e.checked==`boolean`&&(a.checked=e.checked),typeof e.disabled==`boolean`&&(a.disabled=e.disabled),typeof e.customValidity==`string`&&(a.customValidity=e.customValidity.length>1024?e.customValidity.slice(0,1024):e.customValidity),Object.keys(a).length&&(n[t]=a)}return n}function $(e,t,n=!1){return{prevented:!1,controlMutations:{},elementMutations:{},requests:e,errors:t,...n?{timedOut:!0}:{}}}async function At(e,t,n,r){let i=e.limits;if(e.disposed||e.dead||!ct(e))return Q($([],[J(e.fatal?e.fatal:`Executor has been disposed.`)],e.fatalTimeout),i.maxOutputChars);let a=[],o=typeof r?.network==`function`?r.network:void 0,s=r?.allowNetwork===!0&&o!==void 0,c={alive:!0,deadline:Date.now()+(typeof r?.timeoutMs==`number`&&Number.isFinite(r.timeoutMs)&&r.timeoutMs>0?Math.min(Math.floor(r.timeoutMs),3e4):i.eventMs),requests:[],exchanges:[],errors:a,pending:0,deferreds:/* @__PURE__ */ new Set,activity:/* @__PURE__ */ new Set,callback:o,allowNetwork:s,timedOut:!1,networkCallbackPresent:o!==void 0};e.currentDispatch=c,rt(e,c.deadline);try{if(ot(e,`startDispatch`,Tt(t,n,r,i,a)),await Mt(e,c,a),Date.now()>=c.deadline)throw new Z(`Execution timed out`,!0);return Q(Nt(e,c,mt(ot(e,`finishDispatch`),`finishDispatch`),i),i.maxOutputChars)}catch(t){return Q(Pt(e,c,t,i),i.maxOutputChars)}finally{c.alive=!1,nt(c);for(let e of c.deferreds)$e(e);c.deferreds.clear(),e.pendingDeferreds.forEach(e=>{c.deferreds.has(e)}),e.currentDispatch=void 0,e.dead||(e.deadline=1/0)}}function jt(e,t){let n=t.deadline-Date.now();return n<=0?Promise.resolve(!0):new Promise(e=>{let r=!1,i=()=>{r||(r=!0,clearTimeout(a),t.activity.delete(i),e(!1))},a=setTimeout(()=>{r||(r=!0,t.activity.delete(i),e(!0))},n);t.activity.add(i)})}async function Mt(e,t,n){for(;;){if(e.disposed||e.dead||!t.alive)throw new Z(`Executor disposed`,!1);if(Date.now()>=t.deadline)throw new Z(`Execution timed out`,!0);if(st(e,t.deadline,`event`,n,t),t.pending>0){let n=await jt(e,t);if(e.disposed||e.dead||!t.alive)throw new Z(`Executor disposed`,!1);if(n||Date.now()>=t.deadline)throw new Z(`Execution timed out`,!0)}else return}}function Nt(e,t,n,r){let i=[];for(let e of t.errors)Y(i,e);let a=Array.isArray(n.errors)?n.errors:[];for(let e of a)typeof e==`string`&&Y(i,e);let o={prevented:n.prevented===!0,controlMutations:kt(n.controlMutations,r),elementMutations:Ot(n.elementMutations,r),requests:t.requests.slice(),responses:t.exchanges.map(e=>({...e,request:{...e.request,...e.request.body===void 0?{}:{body:e.request.body.slice(0,256)}}})),errors:i};return n.detail!==void 0&&(o.detail=Et(n.detail)),typeof n.navigation==`string`&&n.navigation.length&&(o.navigation=n.navigation.length>St(r,2048)?n.navigation.slice(0,St(r,2048)):n.navigation),o}function Pt(e,t,n,r){let i=e.disposed,a=n instanceof Z?n:void 0,o=X(n),s=!i&&(a?.timedOut===!0||/interrupt|timed out/i.test(o)),c=a!==void 0||Qe(o),l=i?`Executor disposed`:`${s?`Dispatch timed out`:c?`Dispatch exceeded a resource limit`:`Dispatch failed`}: ${o}`,u=[];for(let e of t.errors)Y(u,e);Y(u,l),c&&!e.dead&&!e.disposed&&(e.fatal=J(s?`Dispatch timed out: ${o}`:`Dispatch exceeded a resource limit: ${o}`),e.fatalTimeout=s,et(e));let d=$(t.requests.slice(),u,s);return d.responses=t.exchanges.map(e=>({...e,request:{...e.request,...e.request.body===void 0?{}:{body:e.request.body.slice(0,256)}}})),d.prevented=!1,d}async function Ft(e){let t={options:e??{},execution:e&&e.execution?e.execution:{elements:[],scripts:[],handlers:[],truncated:!0},limits:qe(e?.limits),dead:!1,disposed:!1,fatalTimeout:!1,eventsStarted:0,queue:Promise.resolve(),deadline:1/0,pendingDeferreds:/* @__PURE__ */ new Set,disposeWaiters:/* @__PURE__ */ new Set};e&&e.execution&&Array.isArray(e.execution.elements)&&Array.isArray(e.execution.scripts)&&Array.isArray(e.execution.handlers)||(t.execution={elements:[],scripts:[],handlers:[],truncated:!0},t.fatal=`Executor options.execution must include elements, scripts, and handlers arrays.`);let n=(async()=>{if(t.fatal)return{errors:[t.fatal],fatal:t.fatal};try{return await pt(t)}catch(e){let n=X(e);return et(t),t.fatal=J(`${ft}${n}`),t.fatalTimeout=/interrupt|timed out/i.test(n),{errors:[t.fatal],fatal:t.fatal}}})();return n.catch(()=>void 0),t.readyPromise=n,{ready:n,dispatch:(e,r,i)=>{let a=async()=>{try{let a=await n;return t.disposed?Q($([],[`Executor has been disposed.`],!1),t.limits.maxOutputChars):a.fatal||!ct(t)?Q($([],[J(a.fatal??t.fatal??`Executor context is unavailable.`)],t.fatalTimeout),t.limits.maxOutputChars):typeof e!=`string`||!e||e.length>128?Q($([],[`Dispatch key must be a non-empty element key string of at most 128 characters.`],!1),t.limits.maxOutputChars):[`submit`,`input`,`change`,`click`,`reset`].includes(r)?t.eventsStarted>=t.limits.maxEvents?Q($([],[`Dispatch event limit of ${t.limits.maxEvents} exceeded.`],!1),t.limits.maxOutputChars):(t.eventsStarted++,await At(t,e,r,i)):Q($([],[`Unsupported dispatch event type: ${J(String(r))}`],!1),t.limits.maxOutputChars)}catch(e){let n=X(e);return!t.dead&&!t.disposed&&et(t),Q($([],[J(`Dispatch failed: ${n}`)],/interrupt|timed out/i.test(n)),t.limits.maxOutputChars)}},o=t.queue.then(a,a);return t.queue=o.then(()=>void 0,()=>void 0),o},dispose:()=>tt(t)}}let It=`X-HyperSpace-Site-Jar`,Lt=131072,Rt=524288,zt,Bt=``,Vt=``,Ht=``,Ut=0,Wt=/* @__PURE__ */ new Set,Gt=e=>{self.postMessage(e)};async function Kt(e){let t;try{t=new URL(e)}catch{throw Error(`A script address is invalid`)}if(t.protocol!==`http:`&&t.protocol!==`https:`)throw Error(`Only http(s) scripts can run`);if(t.origin!==Vt)throw Error(`Only scripts from the page’s own site can run`);let n=new AbortController;Wt.add(n);try{let e=await fetch(r(t.href),{signal:n.signal,credentials:`same-origin`,headers:{[It]:Ht}});if(!e.ok)throw Error(`Script request failed with ${e.status}`);let i=(e.headers.get(`Content-Type`)??``).toLowerCase();if(i&&!/(javascript|ecmascript|text\/plain|application\/octet-stream)/.test(i))throw Error(`Script has unsupported type ${i.split(`;`)[0]}`);if(Number(e.headers.get(`Content-Length`)??0)>Lt)throw Error(`Script is too large`);let a=await e.arrayBuffer();if(a.byteLength>Lt)throw Error(`Script is too large`);if(Ut+=a.byteLength,Ut>Rt)throw Error(`Scripts are too large altogether`);return new TextDecoder().decode(a)}finally{Wt.delete(n)}}async function qt(e){let t=new URL(e.url);if(t.origin!==Vt)throw Error(`Cross-origin Ajax is not supported in this Alpha`);let n=new AbortController;Wt.add(n);try{let r=await fetch(`/api/site-request`,{method:`POST`,credentials:`same-origin`,signal:n.signal,headers:{"Content-Type":`application/json`,[It]:Ht},body:JSON.stringify({url:t.href,method:e.method,context:`ajax`,pageUrl:Bt,headers:e.headers,body:e.method===`POST`?{kind:`text`,text:e.body??``,contentType:e.headers[`Content-Type`]??e.headers[`content-type`]??`text/plain;charset=UTF-8`}:void 0})}),i=await r.text();if(!r.ok)throw Error(i.trim().slice(0,500)||`Ajax request failed with ${r.status}`);let a=JSON.parse(i);return{status:a.status,ok:a.ok,url:a.finalUrl,headers:{"content-type":a.contentType},body:a.body}}finally{Wt.delete(n)}}async function Jt(e){Bt=e.pageUrl,Vt=new URL(Bt).origin,Ht=e.jarToken,Ut=0,zt?.dispose(),zt=void 0;let t=await Ft({execution:e.execution,baseUrl:e.pageUrl,fetchScript:Kt,allowScript:({src:e,bytes:t})=>{if(t>Lt)return!1;if(!e)return!0;try{return new URL(e).origin===Vt}catch{return!1}},limits:{memoryBytes:50331648,stackBytes:524288,registrationMs:1200,eventMs:1500,maxEvents:64,maxRequests:6,maxRequestBodyChars:262144,maxResponseChars:1048576,maxScriptBytes:Rt}});zt=t;let n=await t.ready;Gt({kind:`ready`,errors:n.errors,...n.fatal?{fatal:n.fatal}:{}})}self.addEventListener(`message`,e=>{let t=e.data;t.kind===`init`?Jt(t).catch(e=>Gt({kind:`error`,error:e instanceof Error?e.message:String(e)})):t.kind===`dispatch`&&Yt(t)});async function Yt(e){if(!zt)Gt({kind:`result`,id:e.id,result:{prevented:!1,controlMutations:{},elementMutations:{},requests:[],errors:[`The site’s form behaviour is not available.`]}});else try{let t=await zt.dispatch(e.key,e.eventType,{...e.options??{},...e.options?.allowNetwork?{network:qt}:{}});Gt({kind:`result`,id:e.id,result:t})}catch(t){Gt({kind:`result`,id:e.id,result:{prevented:!1,controlMutations:{},elementMutations:{},requests:[],errors:[t instanceof Error?t.message:String(t)]}})}}})();