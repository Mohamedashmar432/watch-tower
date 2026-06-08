// Type declaration shim for mssql — avoids TS7016 "no declaration file" error.
// Real types: npm i --save-dev @types/mssql
declare module "mssql" {
  // Allow: import mssql from 'mssql'  then  mssql.config / mssql.ConnectionPool etc.
  interface config { [key: string]: any; }
  class ConnectionPool {
    constructor(config: any, callback?: any);
    connect(): Promise<this>;
    request(): Request;
    close(): Promise<void>;
    [key: string]: any;
  }
  class Request {
    input(name: string, type: any, value: any): this;
    query(sql: string): Promise<any>;
    execute(procedure: string): Promise<any>;
    [key: string]: any;
  }
  function VarChar(length?: number): any;
  function NVarChar(length?: number): any;
  function Int(): any;
  function BigInt(): any;
  function Bit(): any;
  function DateTime(): any;
  function Float(): any;
  const MAX: number;
  const mssql: any;
  export = mssql;
}
