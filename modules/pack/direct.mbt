///|
fn at(index : Int32) -> Int32 = "aix" "aix_host_at"

///|
fn next_file() -> Int32 = "aix" "aix_host_next_file"

///|
// The host copies each input once. The Wasm allocation stays borrowed
// during the synchronous copy and no memory view escapes the callback.
#unsafe_skip_stub_check
#borrow(data)
fn receive(data : Bytes) -> Unit = "aix" "aix_host_receive"

///|
#unsafe_skip_stub_check
#borrow(data)
fn send(data : Bytes, size : Int32) -> Unit = "aix" "aix_host_send"

///|
fn read_input(size : Int32) -> Bytes {
  let data = Bytes::make(size, (0 : Byte))
  receive(data)
  data
}

///|
fn field(key : Int32) -> UInt64 = "aix" "aix_host_field"

///|
fn write_word(
  buffer : Int32,
  offset : Int32,
  value : UInt32,
  width : Int32,
) -> Unit = "aix" "aix_host_write_word"

///|
fn append(dest : Int32, source : Int32, offset : Int32, length : Int32) -> Unit = "aix" "aix_host_append"
