
import {
  NextFunction,
  Request,
  Response,
} from "express";

export type ValidationType =
  | "STRING"
  | "NUMBER"
  | "BOOLEAN"
  | "OBJECT"
  | "ARRAY"
  | "UUID"
  | "EMAIL"
  | "DATE";

export interface FieldRule {
  type: ValidationType;
  required?: boolean;
  nullable?: boolean;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: RegExp;
  allowedValues?: unknown[];
  itemRule?: FieldRule;
}

export type ValidationSchema = Record<string, FieldRule>;

export interface RequestValidationOptions {
  body?: ValidationSchema;
  query?: ValidationSchema;
  params?: ValidationSchema;
  rejectUnknownFields?: boolean;
  requireJson?: boolean;
}

export interface ValidationIssue {
  location: "body" | "query" | "params";
  field: string;
  message: string;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const EMAIL_PATTERN =
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class RequestValidator {
  validate(
    value: unknown,
    schema: ValidationSchema,
    location: ValidationIssue["location"],
    rejectUnknownFields = true
  ): ValidationIssue[] {
    const issues: ValidationIssue[] = [];

    if (
      value === null ||
      typeof value !== "object" ||
      Array.isArray(value)
    ) {
      return [{
        location,
        field: "$",
        message: "Expected an object.",
      }];
    }

    const input = value as Record<string, unknown>;

    if (rejectUnknownFields) {
      for (const key of Object.keys(input)) {
        if (!Object.prototype.hasOwnProperty.call(schema, key)) {
          issues.push({
            location,
            field: key,
            message: "Unknown field is not permitted.",
          });
        }
      }
    }

    for (const [field, rule] of Object.entries(schema)) {
      const fieldValue = input[field];

      if (fieldValue === undefined) {
        if (rule.required) {
          issues.push({
            location,
            field,
            message: "Required field is missing.",
          });
        }

        continue;
      }

      if (fieldValue === null) {
        if (rule.nullable) {
          continue;
        }

        issues.push({
          location,
          field,
          message: "Null value is not permitted.",
        });

        continue;
      }

      const issue = this.validateField(fieldValue, rule);

      if (issue) {
        issues.push({
          location,
          field,
          message: issue,
        });
      }
    }

    return issues;
  }

  private validateField(
    value: unknown,
    rule: FieldRule
  ): string | null {
    switch (rule.type) {
      case "STRING":
        if (typeof value !== "string") {
          return "Expected a string.";
        }

        if (
          rule.minLength !== undefined &&
          value.length < rule.minLength
        ) {
          return "String is shorter than the allowed minimum.";
        }

        if (
          rule.maxLength !== undefined &&
          value.length > rule.maxLength
        ) {
          return "String exceeds the allowed maximum length.";
        }

        if (
          rule.pattern &&
          !rule.pattern.test(value)
        ) {
          return "String does not match the required format.";
        }

        break;

      case "NUMBER":
        if (
          typeof value !== "number" ||
          !Number.isFinite(value)
        ) {
          return "Expected a finite number.";
        }

        if (
          rule.minimum !== undefined &&
          value < rule.minimum
        ) {
          return "Number is below the allowed minimum.";
        }

        if (
          rule.maximum !== undefined &&
          value > rule.maximum
        ) {
          return "Number exceeds the allowed maximum.";
        }

        break;

      case "BOOLEAN":
        if (typeof value !== "boolean") {
          return "Expected a boolean.";
        }

        break;

      case "OBJECT":
        if (
          typeof value !== "object" ||
          value === null ||
          Array.isArray(value)
        ) {
          return "Expected an object.";
        }

        break;

      case "ARRAY":
        if (!Array.isArray(value)) {
          return "Expected an array.";
        }

        if (
          rule.minimum !== undefined &&
          value.length < rule.minimum
        ) {
          return "Array contains too few items.";
        }

        if (
          rule.maximum !== undefined &&
          value.length > rule.maximum
        ) {
          return "Array contains too many items.";
        }

        if (rule.itemRule) {
          for (let index = 0; index < value.length; index += 1) {
            const itemIssue = this.validateField(
              value[index],
              rule.itemRule
            );

            if (itemIssue) {
              return `Invalid array item at index ${index}: ${itemIssue}`;
            }
          }
        }

        break;

      case "UUID":
        if (
          typeof value !== "string" ||
          !UUID_PATTERN.test(value)
        ) {
          return "Expected a valid UUID.";
        }

        break;

      case "EMAIL":
        if (
          typeof value !== "string" ||
          value.length > 254 ||
          !EMAIL_PATTERN.test(value)
        ) {
          return "Expected a valid email address.";
        }

        break;

      case "DATE":
        if (
          typeof value !== "string" ||
          !Number.isFinite(Date.parse(value))
        ) {
          return "Expected a valid date string.";
        }

        break;

      default:
        return "Unsupported validation type.";
    }

    if (
      rule.allowedValues &&
      !rule.allowedValues.some(
        (allowed) => Object.is(allowed, value)
      )
    ) {
      return "Value is not included in the allowed values.";
    }

    return null;
  }
}

export function createRequestValidationMiddleware(
  options: RequestValidationOptions
) {
  const validator = new RequestValidator();

  return (
    request: Request,
    response: Response,
    next: NextFunction
  ): void => {
    const issues: ValidationIssue[] = [];

    if (options.requireJson) {
      const contentType = request.headers["content-type"] ?? "";

      if (!contentType.toLowerCase().startsWith("application/json")) {
        response.status(415).json({
          error: "UNSUPPORTED_MEDIA_TYPE",
          message: "This endpoint requires application/json.",
        });

        return;
      }
    }

    if (options.body) {
      issues.push(
        ...validator.validate(
          request.body,
          options.body,
          "body",
          options.rejectUnknownFields ?? true
        )
      );
    }

    if (options.query) {
      issues.push(
        ...validator.validate(
          request.query,
          options.query,
          "query",
          options.rejectUnknownFields ?? true
        )
      );
    }

    if (options.params) {
      issues.push(
        ...validator.validate(
          request.params,
          options.params,
          "params",
          options.rejectUnknownFields ?? true
        )
      );
    }

    if (issues.length > 0) {
      response.status(400).json({
        error: "REQUEST_VALIDATION_FAILED",
        message: "One or more request fields failed validation.",
        issues,
      });

      return;
    }

    next();
  };
}
