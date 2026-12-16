<?php

class CustomerHandler extends CustomerDAO
{
    public function __construct()
    {
    }
    
    private $executionFeedback;

    public function getExecutionFeedback()
    {
        return $this->executionFeedback;
    }

    public function setExecutionFeedback($executionFeedback)
    {
        $this->executionFeedback = $executionFeedback;
    }

    public function getAllCustomer()
    {
        $result = $this->getAll();
        return is_array($result) ? $result : [];
    }

    /**
     * Returns an array of Customer objects for the given email.
     * Returns an empty array (never a string) if not found or on DB error.
     */
    public function getSingleRow($email)
    {
        $result = $this->getByEmail($email);
        return is_array($result) ? $result : [];
    }

    public function getCustomerObj($email)
    {
        $c = new Customer();
        $k = $this->getByEmail($email);
        if (!is_array($k)) return $c;
        foreach ($k as $v) {
            $c->setId($v->getId());
            $c->setEmail($v->getEmail());
            $c->setPassword($v->getPassword());
            $c->setPhone($v->getPhone());
            $c->setFullName($v->getFullName());
        }
        return $c;
    }

    public function getCustomerObjByCid($id)
    {
        $c = new Customer();
        $k = $this->getByCid($id);
        if (!is_array($k)) return $c;
        foreach ($k as $v) {
            $c->setId($v->getId());
            $c->setEmail($v->getEmail());
            $c->setPassword($v->getPassword());
            $c->setPhone($v->getPhone());
            $c->setFullName($v->getFullName());
        }
        return $c;
    }

    public function getUsername($_email)
    {
        $_fullName = null;
        foreach ($this->getSingleRow($_email) as $obj) {
            $_fullName = $obj->getFullName();
        }
        if ($_fullName != null) {
            return $_fullName;
        } else {
            $positionOfAt = strpos($_email, "@");
            return substr($_email, 0, $positionOfAt);
        }
    }

    public function insertCustomer(Customer $customer)
    {
        // insert if value is 0, which means this Customer's email still not registered
        if ($this->isCustomerExists($customer->getEmail()) == 0) {
            if ($this->insert($customer)) {
                $this->setExecutionFeedback("You have successfully registered! You can now login.");
            } else {
                $this->setExecutionFeedback(Util::DB_SERVER_ERROR);
            }
        } else {
            $this->setExecutionFeedback("Email already registered.");
        }
    }

    public function updateCustomer(Customer $customer)
    {
        $c_data = [$customer->getId(), $customer->getFullName(), $customer->getPhone(), $customer->getEmail()];
        $c_data_string = implode(", ", $c_data);
        if(Util::has_reserved_words($c_data_string)) {
            $this->setExecutionFeedback("Something is not right.");
        } else {
            if ($this->isCustomerExists($customer->getEmail()) == 1) {
                if ($this->update($customer)) {
                    $this->setExecutionFeedback("You have successfully updated your profile!");
                    return true;
                } else {
                    $this->setExecutionFeedback(Util::DB_SERVER_ERROR);
                }
            } else {
                $this->setExecutionFeedback("This email is not registered.");
            }
        }
        return false;
    }

    public function deleteCustomer(Customer $customer)
    {
        if ($this->isCustomerExists($customer->getEmail()) == 1) {
            if ($this->delete($customer)) {
                $this->setExecutionFeedback("You have successfully deleted your profile!");
            } else {
                $this->setExecutionFeedback(Util::DB_SERVER_ERROR);
            }
        } else {
            $this->setExecutionFeedback("This email is not registered.");
        }
    }

    /**
     * Returns true if password matches the stored hash, false otherwise.
     */
    public function isPasswordMatchWithEmail($password, Customer $customer)
    {
        if (!is_string($password) || strlen($password) > 72 || str_contains($password, "\0")) {
            return false;
        }
        $rows = $this->getSingleRow($customer->getEmail());
        if (empty($rows)) {
            return false;
        }
        $cust = $rows[0];
        if (!password_verify($password, $cust->getPassword())) {
            return false;
        }
        if (password_needs_rehash($cust->getPassword(), PASSWORD_BCRYPT)) {
            $stmt = DB::getInstance()->prepare('UPDATE customer SET password = ? WHERE cid = ? AND password = ?');
            $stmt->execute([password_hash($password, PASSWORD_BCRYPT), $cust->getId(), $cust->getPassword()]);
        }
        return true;
    }

    public function totalCustomersCount()
    {
        return count($this->getAllCustomer());
    }

    public function doesCustomerExists($email) {
        return $this->isCustomerExists($email);
    }

    public function handleIsAdmin($email) {
        return $this->isAdminCount($email);
    }
}
